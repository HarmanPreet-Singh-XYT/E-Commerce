import express, { Request, Response } from 'express';
import { clientIp } from '../middleware/rateLimit';
import { botGuard } from '../lib/botguard';
import { client } from '../data/DB';
import { randomBytes } from 'crypto';
import bcrypt from 'bcrypt';
import { checkSecondFactor } from '../lib/secondFactor';
import { issueToken, passwordMatches, signGoogleSignupToken, verifyGoogleSignupToken, verifyToken } from '../lib/auth';
import { issueEmailVerification } from '../lib/account';
import { sendSignupAttempt } from '../lib/mailer';
import { randomInt } from 'crypto';
import { googleProfile } from '../controller/auth-controller'
import { signInSchema,signUpSchema,tokenSchema,googleAuthSchema,googleCompleteSchema } from '../validators/authenticationValidation';
import { attributeReferral } from '../lib/referrals';
import { DEMO_EMAIL, demoMode } from '../lib/demo';
import { matchedData, validationResult } from 'express-validator';
const saltRounds = 10;
const router = express.Router();
const userTable = 'users';
const JWT_SECRET = process.env.JWT_ENCRYPTION_KEY as string;
const JWT_EXPIRATION = '7d';
// A valid bcrypt hash of a random string, compared against when the email is unknown.
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), 10);

if (!JWT_SECRET) {
    throw new Error('JWT_ENCRYPTION_KEY environment variable is not set');
}
interface JwtPayload {
    userID: number;
    iat: number;
    exp: number;
}
router.post('/user/signup/:promotional',botGuard,signUpSchema, async (req: Request, res: Response) => {
    const result = validationResult(req);
    if(!result.isEmpty()){
        return res.status(400).json({ message: 'Validation error', fields: [...new Set(result.array().map(e => (e as any).path))] });
    }
    const {promotional, userName, email: rawEmail, password, mobile_number, dob, referralCode} = matchedData(req);
    const email = String(rawEmail).trim().toLowerCase();
    const dbPromotional = promotional != 'false';
    const creationIP = clientIp(req);
    // The same answer whether or not the email/phone is already registered: this endpoint must not reveal who has an account.
    // (The owner is told by email instead.) A new account cannot sign in until its email is confirmed, so signing in
    // with the password just chosen doesn't give the answer away either.
    const accepted = () => res.status(200).json({ message: 'Check your email to confirm your account, then sign in.' });
    try {
        // Hash first so a new and an existing address take the same time.
        const hash = await bcrypt.hash(password, saltRounds);
        const existing = await client.query(`SELECT email, username FROM "${userTable}" WHERE lower(email) = lower($1) OR mobile_number = $2 LIMIT 1`, [email, mobile_number]);
        if (existing.rows[0]) {
            void sendSignupAttempt(existing.rows[0].email, existing.rows[0].username).catch(err => console.error('signup notice failed', err));
            return accepted();
        }
        const insertQuery = `
            INSERT INTO "${userTable}" (userID, userName, email, password, mobile_number, dob, creation_ip, role, update_ip, promotional, signup_unconfirmed)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'customer', $7, $8, true);
        `;
        let userID = randomInt(1, 2147483647); // max safe postgres int4
        for (let attempt = 0; ; attempt++) {
            try {
                await client.query(insertQuery, [userID, userName, email, hash, mobile_number, dob, creationIP, dbPromotional]);
                break;
            } catch (err: any) {
                // Random id collided: draw another. Anything else unique (a racing sign-up for the same email) looks like "already registered".
                if (err.code === '23505' && String(err.constraint ?? '').includes('pkey') && attempt < 4) { userID = randomInt(1, 2147483647); continue; }
                if (err.code === '23505') return accepted();
                throw err;
            }
        }
        await attributeReferral(userID, referralCode);
        // Fire and forget: a mail hiccup must not fail signup (the customer can ask for another link).
        void issueEmailVerification(userID).catch(err => console.error('verification email failed', err));
        return accepted();
    } catch (error) {
        console.error('[auth]: request failed', error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/user/signin/:remember',signInSchema, async (req: Request, res: Response) => {
    const result = validationResult(req);
    if(result.isEmpty()){
        const { email, password } = matchedData(req);
        const {remember} = matchedData(req);
        try {
            // Check if the email exists
            const query = `
                SELECT * FROM "${userTable}" WHERE lower(email) = lower($1);
            `;
            const values = [email];
            const result = await client.query(query, values);

            // One message for "no such account" and "wrong password", and the same
            // amount of bcrypt work either way, so neither the body nor the timing
            // reveals which emails are registered.
            const user = result.rows[0];
            const passwordMatch = await passwordMatches(password, user?.password ?? DUMMY_HASH);
            // A not-yet-confirmed sign-up gets the same answer as a wrong password (see sign-up).
            if (!user || !passwordMatch || user.signup_unconfirmed) {
                return res.status(401).json({ error: 'Incorrect email or password' });
            }
            // Only said once the password is right, so this can't be used to probe for accounts.
            if (user.disabled_at) return res.status(403).json({ error: 'This account has been disabled. Please contact support.' });
            // Two-step sign-in: the password alone is not enough. 202 asks the browser for the code; the same endpoint then takes it.
            if (user.totp_enabled_at) {
                const given = typeof req.body?.code === 'string' ? req.body.code : '';
                if (!given.trim()) return res.status(202).json({ twoFactor: true, message: 'Enter the code from your authenticator app.' });
                if (!(await checkSecondFactor(user.userid, given))) return res.status(401).json({ error: 'That code is not right.', code: 'TWO_FACTOR_INVALID' });
            }
            const userData = {
                userName:user.username,userID: user.userid, email: user.email, mobile_number: user.mobile_number, dob: user.dob
            }
            if(remember != 'false'){
                const token = await issueToken(user.userid, JWT_EXPIRATION);
                // Successful sign-in
                return res.status(200).json({ message: 'Sign-in successful', token, userData });
            }else{
                // Successful sign-in
                const token = await issueToken(user.userid, '1d');
                return res.status(200).json({ message: 'Sign-in successful', token, userData });
            }
            
        } catch (error) {
            console.error('[auth]: request failed', error);
            res.status(500).json({ error: 'Server error' });
        }
    }else
        return res.status(400).json({ error: 'Validation Error' });
    
});
// The "try the demo" button: no credentials, only exists while DEMO_MODE=true (see lib/demo).
router.post('/user/demo-signin', async (_req: Request, res: Response) => {
    if (!demoMode()) return res.status(404).json({ error: 'Not found' });
    try {
        const user = (await client.query(`SELECT * FROM "${userTable}" WHERE email = $1 AND is_demo AND disabled_at IS NULL`, [DEMO_EMAIL])).rows[0];
        if (!user) return res.status(503).json({ error: 'The demo account is not available right now.' });
        const token = await issueToken(user.userid, '2h');
        res.status(200).json({ message: 'Sign-in successful', token, userData: userPayload(user) });
    } catch (error) {
        console.error('[auth]: request failed', error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/user/session-check',tokenSchema, async (req: Request, res: Response) => {
    const result = validationResult(req);
    if(result.isEmpty()){
        const { token } = matchedData(req);
        try {
            const who = await verifyToken(token);
            if (!who) return res.status(401).json({ message: 'Invalid session' });
            const userID = who.userId;
            const query = `
                SELECT * FROM "${userTable}" WHERE userid = $1;
            `;
            const result = await client.query(query, [userID]);
    
            const user = result.rows[0];
            if (!user) {
                return res.status(404).json({ message: 'User not found' });
            }
    
            const userData = {
                userName:user.username,
                userID: user.userid,
                email: user.email,
                mobile_number: user.mobile_number,
                dob: user.dob,
                emailVerified: !!user.email_verified_at,
                promotional: !!user.promotional
            };
    
            res.status(200).json({ message: 'Sign-in successful', userData });
        } catch (error) {
            console.error('[auth]: request failed', error);
            res.status(500).json({ message: 'Internal Server Error' });
        }
    }else
        {
            res.status(400).json({ message: 'Validation error' });
        }
    
});
const userPayload = (user: any) => ({ userName: user.username, userID: user.userid, email: user.email, mobile_number: user.mobile_number, dob: user.dob });

router.post('/auth/google',googleAuthSchema,async (req:Request,res:Response)=>{
    if (!validationResult(req).isEmpty()) return res.status(400).json({ message: 'Validation error' });
    const {code} = matchedData(req);
    try {
        const profile = await googleProfile(code);
        if (!profile || !profile.verified) return res.status(401).json({ error: 'Google could not verify this account' });
        const user = (await client.query(`SELECT * FROM "${userTable}" WHERE lower(email) = lower($1) AND deleted_at IS NULL`, [profile.email])).rows[0];
        if (!user) {
            // No account yet: hand back proof that Google vouched for this email so the browser can finish sign-up (phone + birthday).
            return res.status(404).json({
                error: 'No account uses this Google email yet.',
                signupToken: signGoogleSignupToken(profile.email, profile.name),
                email: profile.email,
                name: profile.name,
            });
        }
        if (user.disabled_at) return res.status(403).json({ error: 'This account has been disabled. Please contact support.' });
        // Google's one-time code cannot be asked for twice, so an account with two-step sign-in has to use its password and code.
        if (user.totp_enabled_at) return res.status(403).json({ error: 'This account uses two-step sign-in. Sign in with your email, password and authenticator code instead.', code: 'TWO_FACTOR_USE_PASSWORD' });
        // Google has just proven they own this address.
        await client.query(`UPDATE "${userTable}" SET email_verified_at = COALESCE(email_verified_at, now()), signup_unconfirmed = false WHERE userid = $1`, [user.userid]);
        const token = await issueToken(user.userid, JWT_EXPIRATION);
        res.status(200).json({ message: 'Sign-in successful', token, userData: userPayload(user) });
    } catch (error) {
        console.error('[auth]: request failed', error);
        res.status(500).json({message:'Server Error'});
    }
});

router.post('/auth/google/complete', googleCompleteSchema, async (req: Request, res: Response) => {
    const v = validationResult(req);
    if (!v.isEmpty()) return res.status(400).json({ message: 'Validation error', fields: [...new Set(v.array().map(e => (e as any).path))] });
    const { signupToken, mobile_number, dob, promotional } = matchedData(req);
    const proof = verifyGoogleSignupToken(signupToken);
    if (!proof) return res.status(401).json({ error: 'Your Google sign-up expired. Please start again.' });
    try {
        const taken = await client.query(`SELECT 1 FROM "${userTable}" WHERE lower(email) = lower($1) OR mobile_number = $2`, [proof.email, mobile_number]);
        if (taken.rowCount) return res.status(409).json({ error: 'That phone number or email is already registered. Try signing in instead.' });
        // Google sign-in users have no password of their own; a random one keeps the column valid and they can set one via "Forgot password".
        const hash = await bcrypt.hash(randomBytes(24).toString('hex'), saltRounds);
        const name = (proof.name || proof.email.split('@')[0]).trim().slice(0, 64).padEnd(2, '_');
        let userID = randomInt(1, 2147483647);
        for (let attempt = 0; ; attempt++) {
            try {
                await client.query(
                    `INSERT INTO "${userTable}" (userID, userName, email, password, mobile_number, dob, creation_ip, role, update_ip, promotional, email_verified_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, 'customer', $7, $8, now())`,
                    [userID, name, proof.email.trim().toLowerCase(), hash, mobile_number, dob, clientIp(req), promotional === true || promotional === 'true']);
                break;
            } catch (err: any) {
                if (err.code === '23505' && String(err.constraint ?? '').includes('pkey') && attempt < 4) { userID = randomInt(1, 2147483647); continue; }
                if (err.code === '23505') return res.status(409).json({ error: 'That phone number or email is already registered. Try signing in instead.' });
                throw err;
            }
        }
        const token = await issueToken(userID, JWT_EXPIRATION);
        res.status(200).json({ message: 'Account created', token, userData: { userName: name, userID, email: proof.email, mobile_number, dob } });
    } catch (error) {
        console.error('[auth]: request failed', error);
        res.status(500).json({ error: 'Server error' });
    }
});
export default router;
