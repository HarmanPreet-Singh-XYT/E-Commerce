import axios from 'axios';
import { oauth2Client } from '../utils/googleAPI';

export interface GoogleProfile { email: string; name: string; verified: boolean }

/** Exchanges the browser's auth code for the Google account's profile, or null if Google rejects it. */
export const googleProfile = async (code: string): Promise<GoogleProfile | null> => {
    try {
        const googleRes = await oauth2Client.getToken(code);
        oauth2Client.setCredentials(googleRes.tokens);
        const userRes = await axios.get(
            'https://www.googleapis.com/oauth2/v1/userinfo?alt=json',
            { headers: { Authorization: `Bearer ${googleRes.tokens.access_token}` } }
        );
        const email = userRes.data?.email;
        if (typeof email !== 'string' || !email) return null;
        return { email, name: String(userRes.data?.name ?? ''), verified: userRes.data?.verified_email === true };
    } catch (error) {
        return null;
    }
};
