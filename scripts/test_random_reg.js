/**
 * Script to test random user registration via Supabase.
 */
const { createClient } = require('@supabase/supabase-js');

const url = 'https://gcaohjowfxcrhehqglwv.supabase.co';
const key = 'sb_publishable_hR5FeWrt2obk419MoyAezQ_29uzmaaU';

const testUserPassword = process.env.TEST_USER_PASSWORD;

if (!testUserPassword) {
    console.error('TEST_USER_PASSWORD must be set in environment variables.');
    process.exit(1);
}

const supabase = createClient(url, key);

async function testRandomRegistration() {
    const randomEmail = `test_${Date.now()}@example.com`;
    console.log(`Attempting to Register Random User: ${randomEmail}`);

    const { data, error } = await supabase.auth.signUp({
        email: randomEmail,
        password: testUserPassword,
        options: {
            data: { name: 'Test User' }
        }
    });

    if (error) {
        console.error('❌ REGISTRATION FAILED:', error.message);
        console.error('Error Details:', error);
    } else {
        console.log('✅ REGISTRATION SUCCESS!');
        console.log('User ID:', data.user?.id);
    }
}

testRandomRegistration();
