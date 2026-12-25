/**
 * Script to test Supabase login functionality.
 */
const { createClient } = require('@supabase/supabase-js');

// Credentials you provided earlier
const url = 'https://gcaohjowfxcrhehqglwv.supabase.co';
const key = 'sb_publishable_hR5FeWrt2obk419MoyAezQ_29uzmaaU';

const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD;

if (!superAdminPassword) {
    console.error('SUPER_ADMIN_PASSWORD must be set in environment variables.');
    process.exit(1);
}

const supabase = createClient(url, key);

async function test() {
    console.log("Attempting to login as super@etamax.com...");
    const { data, error } = await supabase.auth.signInWithPassword({
        email: 'super@etamax.com',
        password: superAdminPassword
    });

    if (error) {
        console.error('❌ Login Failed:', error.message);
    } else {
        console.log('✅ Login Success!');
        console.log('User ID:', data.user.id);
        console.log('Role in Metadata:', data.user.user_metadata.role);
    }
}

test();
