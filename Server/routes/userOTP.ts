import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import { sendOtpEmail } from '../lib/mailer';
import bcrypt from 'bcrypt';
import { randomInt, timingSafeEqual } from 'crypto';
import { EmailPasswordOtpSchema, EmailSchema } from '../validators/userOTPValidation';
import { matchedData, validationResult } from 'express-validator';
const router = express.Router();
const userTable = 'users';
const totalDigits = 6;
const saltRounds = 10;
const MAX_OTP_ATTEMPTS = 5;
const senderEmail = process.env.SMTP_USER;
const senderName = process.env.SMTP_SENDERNAME;
const generateOTP = (totalDigit:number)=>{
    const OTP:number[] = [];
    for(let x=0; x<totalDigit;x++){
        OTP[x] = randomInt(0, 10); // 0–9 inclusive, cryptographically secure
    };
    return OTP.join("");
}
router.post('/user/send-forgot-otp',EmailSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(result.isEmpty()){
        const {email: rawEmail} = matchedData(req);
        const email = String(rawEmail).trim().toLowerCase();
        try {
            // Check if the email exists
            const query = `
                SELECT * FROM "${userTable}" WHERE lower(email) = lower($1);
            `;
            const values = [email];
            const result = await client.query(query, values);
    
            if (result.rows.length === 0) {
                // Same answer as success, so this endpoint can't be used to discover who has an account.
                return res.status(200).json({ message: 'OTP sent successfully' });
            }
    
            // Register OTP in DB — store as "CODE:expiryEpochMs" so no schema change is needed
            const GeneratedOTP = generateOTP(totalDigits);
            const expiryMs = Date.now() + 5 * 60 * 1000; // 5 minutes from now
            const randomOTP = `${GeneratedOTP}:${expiryMs}`;
            try {
                const query2 = `UPDATE "${userTable}" SET otp = $1, otp_attempts = 0 WHERE lower(email) = lower($2)`;
                const values2 = [randomOTP, email];
                await client.query(query2,values2);
            } catch (error) {
                return res.status(500).json({ error: 'Server error' });
            }
            
            
            // Best-effort send: the response is the same and takes the same time whether the mail goes out or not, so this endpoint reveals nothing.
            void sendOtpEmail(email, result.rows[0].username, GeneratedOTP).catch(err => console.error('otp email failed', err));
            res.status(200).json({ message: 'OTP sent successfully' });
        } catch (error) {
            res.status(500).json({ error: 'Server error' });
        }
    }else
    {
        res.status(400).json({ message: 'Validation error' });
    }
});
router.post('/user/reset-password',EmailPasswordOtpSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(result.isEmpty()){
        const { email: rawEmail, password, otp } = matchedData(req);
        const email = String(rawEmail).trim().toLowerCase();
        // Stored OTP format is "CODE:expiryEpochMs"
        try {
            const row = (await client.query(`SELECT otp, otp_attempts FROM "${userTable}" WHERE lower(email) = lower($1)`, [email])).rows[0];
            const stored = row?.otp as string | null | undefined;
            if (!row || !stored || !stored.includes(':')) {
                return res.status(400).json({message:'Incorrect OTP'});
            }
            if (row.otp_attempts >= MAX_OTP_ATTEMPTS) {
                // Burn the code: a six-digit space can't survive unlimited guessing.
                await client.query(`UPDATE "${userTable}" SET otp = NULL WHERE lower(email) = lower($1)`, [email]);
                return res.status(400).json({message:'Incorrect OTP'});
            }
            const [storedCode, expiryStr] = stored.split(':');
            const a = Buffer.from(storedCode);
            const b = Buffer.from(String(otp));
            if (a.length !== b.length || !timingSafeEqual(a, b)) {
                await client.query(`UPDATE "${userTable}" SET otp_attempts = otp_attempts + 1 WHERE lower(email) = lower($1)`, [email]);
                return res.status(400).json({message:'Incorrect OTP'});
            }
            if (Date.now() > parseInt(expiryStr, 10)) {
                return res.status(410).json({message:'Expired OTP'});
            }
            const hash = await bcrypt.hash(password, saltRounds);
            // One-time use, and bumping token_version signs out every existing session
            // (including whoever may have been using the old password).
            await client.query(
                `UPDATE "${userTable}" SET password = $1, otp = NULL, otp_attempts = 0, token_version = token_version + 1 WHERE lower(email) = lower($2)`,
                [hash, email]);
            return res.status(200).json({message:'Successfully Changed Password'});
        } catch (error) {
            return res.status(500).json({error:'Server error'});
        }
    }else
    {
        res.status(400).json({ message: 'Validation error' });
    }
})
export default router;