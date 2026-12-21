'use server';

import razorpay from '@/lib/razorpay';
import connectToDatabase from '@/lib/db';
import Payment, { PaymentStatus, PaymentMethod } from '@/models/Payment';
import Event from '@/models/Event';
import Team, { TeamStatus, PaymentStatus as TeamPaymentStatus } from '@/models/Team';
import Registration, { RegStatus } from '@/models/Registration';
import { getSession } from '@/lib/auth';
import { bypassCheckLimiter } from '@/lib/ratelimit';
import { randomUUID, timingSafeEqual } from 'crypto';

function isMockPaymentMode(): boolean {
    return !process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID.includes('placeholder');
}

function timingSafeStringEqual(value: string | undefined, expected: string | undefined): boolean {
    if (!value || !expected) return false;

    const valueBuffer = Buffer.from(value);
    const expectedBuffer = Buffer.from(expected);
    if (valueBuffer.length !== expectedBuffer.length) return false;

    return timingSafeEqual(valueBuffer, expectedBuffer);
}

export async function checkBypassCodeAction(code: unknown): Promise<boolean> {
    if (typeof code !== 'string' || code.length < 1 || code.length > 64) return false;

    const session = await getSession();
    if (!session?.user?.id) return false;

    const { success } = await bypassCheckLimiter.limit(`bypass:${session.user.id}`);
    if (!success) return false;

    return timingSafeStringEqual(code, process.env.PAYMENT_BYPASS_CODE);
}

// Prompt 17: Initiate Payment
export async function initiatePaymentAction(eventId: string, slotId: string, teamId?: string, bypassCode?: string) {
    const session = await getSession();
    if (!session || !session.user.id) return { error: "Unauthorized" };

    try {
        await connectToDatabase();

        // 1. Fetch Price
        const event = await Event.findById(eventId);
        if (!event) return { error: "Event not found" };

        // Verify Bypass Code if provided (Security check)
        const isBypassValid = timingSafeStringEqual(bypassCode, process.env.PAYMENT_BYPASS_CODE);
        if (bypassCode && !isBypassValid) {
            return { error: "Invalid Bypass Code" };
        }

        // Checks for Team Event Payment Logic
        if (teamId) {
            const Team = (await import('@/models/Team')).default;
            const team = await Team.findById(teamId);
            if (!team) return { error: "Team not found" };

            // Check if user is a Member of the team (Leader OR Member)
            const isMember = team.members.some((m: any) => m.userId.toString() === session.user.id);
            if (!isMember) {
                return { error: "You are not a member of this team." };
            }

            // Only Leader can pay for team events
            if (team.leaderId.toString() !== session.user.id) {
                return { error: "Only the Team Leader can initiate payment for the team." };
            }
        }

        // Fetch User for Roll No
        const User = (await import('@/models/User')).default;
        const userDoc = await User.findById(session.user.id);
        const rollNo = userDoc?.rollNumber || "N/A";

        const amount = event.price * 100; // Paise
        const currency = 'INR';

        // 2. Create Razorpay Order
        // Implement Rate Limiting here in production
        const options = {
            amount: amount,
            currency: currency,
            receipt: randomUUID(),
            notes: {
                userId: session.user.id,
                studentName: (session.user as any).name || (session.user as any).user_metadata?.name || "Unknown",
                rollNo: rollNo.substring(0, 20), // ADDED ROLL NO
                eventName: event.name.substring(0, 40), // Razorpay note limits
                clubName: event.club || (event as any).category || "Etamax",
                eventId: eventId,
                slotId: slotId,
                teamId: teamId || '',
                // Single event split
                [`Club_${(event.club || (event as any).category || "General").replace(/[^a-zA-Z0-9]/g, '').substring(0, 20)}`]: event.price
            }
        };

        // Check for Mock Mode
        const isMock = isMockPaymentMode();

        let order;
        if (isMock) {
            order = { id: `mock_order_${randomUUID()}` };
        } else {
            order = await razorpay.orders.create(options as any);
        }

        // 3. Create Local Payment Record
        await Payment.create({
            userId: session.user.id,
            amount: event.price, // Storing in Rupees in DB for readability or paise? Model usually stores what you prefer. Let's assume Rupees as per previous chats, but consistency matters. Let's store Rupees.
            currency: 'INR',
            method: PaymentMethod.ONLINE,
            status: PaymentStatus.INITIATED,
            gatewayOrderId: order.id,
            metadata: {
                eventId,
                slotId,
                teamId,
            }
        });

        return {
            success: true,
            isMock,
            orderId: order.id,
            amount: amount,
            key: process.env.RAZORPAY_KEY_ID
        };

    } catch (error) {
        console.error("Payment Init Error:", error);
        return { error: "Failed to initiate payment" };
    }
}

// Prompt 20 (Simulated): Mock Webhook Trigger
// In real dev, we might use the actual webhook route, but for pure simulation without ngrok:
export async function simulateMockPaymentAction(orderId: string, shouldSucceed: boolean = true) {
    const session = await getSession();
    if (!session || !session.user.id) return { error: "Unauthorized" };
    if (!isMockPaymentMode() || !orderId.startsWith('mock_order_')) {
        return { error: "Unauthorized" };
    }

    await connectToDatabase();
    const payment = await Payment.findOne({ gatewayOrderId: orderId });
    if (
        !payment ||
        String(payment.userId) !== String(session.user.id) ||
        payment.status !== PaymentStatus.INITIATED
    ) {
        return { error: "Unauthorized" };
    }

    const { userId, eventId, slotId, teamId } = payment.metadata as any;

    // Simulate payment failure
    if (!shouldSucceed) {
        payment.status = PaymentStatus.FAILED;
        payment.gatewayPaymentId = `mock_fail_${randomUUID()}`;
        await payment.save();

        console.log(`Mock Payment Failed: ${orderId}`);

        // CLEANUP: Delete registrations and revert changes (same as webhook)
        const Team = (await import('@/models/Team')).default;
        const { TeamStatus, PaymentStatus: TeamPayStatus } = await import('@/models/Team');
        const Registration = (await import('@/models/Registration')).default;

        try {
            if (teamId) {
                // Team event failure - clean up all members
                const team = await Team.findById(teamId);
                if (team) {
                    console.log(`Cleaning up team ${teamId} after mock payment failure`);

                    // Delete all team member registrations created by this payment
                    const deletedRegs = await Registration.deleteMany({
                        teamId: teamId,
                        paymentId: payment._id
                    });
                    console.log(`Deleted ${deletedRegs.deletedCount} team registrations`);

                    // Revert team status to OPEN (unpaid state)
                    team.status = TeamStatus.OPEN;

                    // Mark all team members as PENDING (unpaid)
                    team.members.forEach((m: any) => {
                        m.paymentStatus = TeamPayStatus.PENDING;
                    });
                    await team.save();

                    // Release slot capacity for entire team
                    const Slot = (await import('@/models/Slot')).default;
                    await Slot.findByIdAndUpdate(slotId, {
                        $inc: { teamsCount: -1 }
                    });
                    console.log(`Released slot capacity for 1 team`);
                }
            } else {
                // Solo event failure - clean up user's registration
                console.log(`Cleaning up solo registration for user ${userId} after mock payment failure`);

                const deletedRegs = await Registration.deleteMany({
                    userId: userId,
                    eventId: eventId,
                    paymentId: payment._id
                });
                console.log(`Deleted ${deletedRegs.deletedCount} solo registration(s)`);

                // Release slot capacity
                const Slot = (await import('@/models/Slot')).default;
                await Slot.findByIdAndUpdate(slotId, {
                    $inc: { registeredCount: -1 }
                });
                console.log(`Released slot capacity for solo event`);
            }
        } catch (cleanupErr) {
            console.error('Error during mock payment failure cleanup:', cleanupErr);
        }

        return { success: false, message: "Payment failed (simulated)" };
    }

    // Simulate payment success (existing logic)
    payment.status = PaymentStatus.SUCCESS;
    payment.gatewayPaymentId = `mock_pay_${randomUUID()}`;
    await payment.save();

    // Importing Team/Event inside function to avoid circular deps if any (though usually fine)
    const Team = (await import('@/models/Team')).default;
    const Event = (await import('@/models/Event')).default;
    // Registration needs to be imported or use model string
    const Registration = (await import('@/models/Registration')).default;
    // Enum imports
    // Actually we need to just update DB directly or use the models we imported at top if available.
    // We imported Payment, Event at top. Team is missing in imports.

    if (teamId) {
        const team = await Team.findById(teamId);
        if (team) {
            // "Leader pays for everyone" logic:
            // Mark ALL members as PAID
            team.members.forEach((m: any) => {
                m.paymentStatus = TeamPaymentStatus.PAID;
            });

            // Check for minimum size (default to 2 as per new rule)
            const eventDoc = await Event.findById(eventId);
            const minSize = eventDoc?.minTeamSize || 2;

            // If team size is sufficient, confirm the team
            if (team.members.length >= minSize) {
                team.status = TeamStatus.CONFIRMED;
                const Slot = (await import('@/models/Slot')).default;
                // For team events, increment teamsCount (not registeredCount)
                await Slot.findByIdAndUpdate(slotId, { $inc: { teamsCount: 1 } });
            }
            await team.save();

            // Create registration records for ALL team members
            const User = (await import('@/models/User')).default;
            for (const member of team.members) {
                const memberUser = await User.findById(member.userId);
                if (!memberUser) continue;

                await Registration.create({
                    userId: memberUser._id,
                    eventId,
                    teamId,
                    slotId,
                    paymentId: payment._id,
                    status: 'CONFIRMED',
                    qrCodeHash: randomUUID(),
                });
            }
        }
    } else {
        // Update Slot Capacity
        const Slot = (await import('@/models/Slot')).default;
        await Slot.findByIdAndUpdate(slotId, { $inc: { registeredCount: 1 } });

        // Create solo registration
        await Registration.create({
            userId,
            eventId,
            teamId,
            slotId,
            paymentId: payment._id,
            status: 'CONFIRMED',
            qrCodeHash: randomUUID(),
        });
    }

    return { success: true };
}

// Prompt 31: Handle Payment Failure (Cleanup)
export async function handlePaymentFailure(registrationIds: string[]) {
    const session = await getSession();
    if (!session || !session.user.id) return { error: "Unauthorized" };

    try {
        await connectToDatabase();

        // Use top-level imports or dynamic if preferred, but for Enum we need the value.
        // Since we imported Registration at top, let's use it.
        const Slot = (await import('@/models/Slot')).default;

        const registrations = await Registration.find({
            _id: { $in: registrationIds },
            userId: session.user.id,
            status: { $ne: RegStatus.CONFIRMED }
        }).populate('slotId');

        if (registrations.length === 0) {
            return { success: true, message: "No pending registrations found to cancel." };
        }

        for (const reg of registrations) {
            if (reg.slotId) {
                await Slot.findByIdAndUpdate(reg.slotId._id, { $inc: { registeredCount: -1 } });
            }

            reg.status = RegStatus.CANCELLED;
            await reg.save();
        }

        return { success: true, cancelledCount: registrations.length };

    } catch (error) {
        console.error("Payment Failure Cleanup Error:", error);
        return { error: "Cleanup failed" };
    }
}
