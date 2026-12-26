import { issueToken, passwordMatches } from '../lib/auth';
import { issueEmailVerification } from '../lib/account';
import { checkSecondFactor } from '../lib/secondFactor';
import { badRequest } from '../lib/http';
import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import bcrypt from 'bcrypt';
import { matchedData, validationResult } from 'express-validator';
import { AddressUpdateSchema, cartQtyUpdate, defaultUpdateSchema, insertAddressSchema, userUpdateSchema } from '../validators/userUpdateValidation';

const saltRounds = 10;
const router = express.Router();
const userTable = 'users';

const getAuthenticatedUserID = (req: Request): number | null => req.userId ?? null;


// Update user route
router.put('/user',userUpdateSchema, async (req: Request, res: Response) => {
    const result = validationResult(req);
    if(result.isEmpty()){
        const { userName, email: rawEmail, password, mobile_number, dob, userID, currentPassword, code } = matchedData(req);
        const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : rawEmail;

        const authenticatedUserID = getAuthenticatedUserID(req);
        if (!authenticatedUserID || authenticatedUserID !== Number(userID)) {
            return res.status(403).json({ error: 'Forbidden' });
        }

        const updatedIP = req.ip; // Capture the IP address from the request

        try {
            // Changing the sign-in credentials needs proof of the current password (and the
            // authenticator code when two-step sign-in is on), so a stolen session cookie alone
            // can't take over the account.
            if (email || password) {
                const row = (await client.query(`SELECT password, email, totp_enabled_at FROM "${userTable}" WHERE userid = $1`, [userID])).rows[0];
                const ok = row && typeof currentPassword === 'string' && await passwordMatches(currentPassword, row.password);
                if (!ok) return res.status(403).json({ error: 'Current password is incorrect' });
                if (row.totp_enabled_at) {
                    if (!code || !(await checkSecondFactor(Number(userID), code))) {
                        return res.status(403).json({ error: 'Enter the code from your authenticator app.', code: 'TWO_FACTOR_REQUIRED' });
                    }
                }
                if (email && email !== row.email) {
                    const taken = await client.query(`SELECT 1 FROM "${userTable}" WHERE lower(email) = lower($1) AND userid <> $2`, [email, userID]);
                    if (taken.rowCount) return res.status(409).json({ error: 'That email is already in use' });
                }
            }
            if (mobile_number) {
                const taken = await client.query(`SELECT 1 FROM "${userTable}" WHERE mobile_number = $1 AND userid <> $2`, [mobile_number, userID]);
                if (taken.rowCount) return res.status(409).json({ error: 'That phone number is already in use' });
            }
            // Validate input (optional)
            const updates = [];
            const values = [];
            let valueIndex = 1;

            if (userName) {
                updates.push(`userName = $${valueIndex++}`);
                values.push(userName);
            }
            if (email) {
                updates.push(`email = $${valueIndex++}`);
                values.push(email);
                // A new address has to be confirmed before it can receive orders.
                updates.push(`email_verified_at = NULL`);
                // Sessions opened against the old address end; this one gets a fresh token below.
                updates.push(`token_version = token_version + 1`);
            }
            if (password) {
                const hash = await bcrypt.hash(password, saltRounds);
                updates.push(`password = $${valueIndex++}`);
                values.push(hash);
                // Ends every other session; this one gets a fresh token below.
                updates.push(`token_version = token_version + 1`);
            }
            if (mobile_number) {
                updates.push(`mobile_number = $${valueIndex++}`);
                values.push(mobile_number);
            }
            if (dob) {
                updates.push(`dob = $${valueIndex++}`);
                values.push(dob);
            }

            // Always update the updated_ip field
            updates.push(`update_ip = $${valueIndex++}`);
            values.push(updatedIP);

            if (updates.length === 0) {
                return res.status(400).json({ error: 'No fields provided for update' });
            }

            values.push(userID);
            const updateQuery = `UPDATE "${userTable}" SET ${updates.join(', ')} WHERE userID = $${valueIndex}`;

            await client.query(updateQuery, values);
            if (email) void issueEmailVerification(Number(userID)).catch(err => console.error('verification email failed', err));

            res.status(200).json({ message: 'User updated successfully', ...(password || email ? { token: await issueToken(userID) } : {}) });
        } catch (error) {
            res.status(500).json({ error: 'Server error' });
        }
    }
    else
    {
        return badRequest(res, result);
    }
});
router.put('/user/update/address',AddressUpdateSchema, async (req: Request, res: Response) => {
    const result = validationResult(req);
    if(result.isEmpty()){
        const { userID, addressID, addressType, contactNumber, addressLine1, addressLine2, city, state, country, postalCode, userName } = matchedData(req);

        const authenticatedUserID = getAuthenticatedUserID(req);
        if (!authenticatedUserID || authenticatedUserID !== Number(userID)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const values = [addressType, contactNumber, addressLine1, addressLine2, city, state, country, postalCode, userName, addressID, userID];
        const conn = await client.connect();
        try {
            await conn.query('BEGIN');
            const cur = (await conn.query(`SELECT is_default FROM addresses WHERE addressid = $1 AND userid = $2 AND deleted_at IS NULL FOR UPDATE`, [addressID, userID])).rows[0];
            if (!cur) { await conn.query('ROLLBACK'); return res.status(404).json({ message: 'Address not found' }); }
            const used = (await conn.query(`SELECT 1 FROM shipping WHERE addressid = $1 LIMIT 1`, [addressID])).rowCount;
            let newID = addressID;
            if (used) {
                // An order already ships to this row: keep it as it was and save the edit as a new address.
                await conn.query(`UPDATE addresses SET deleted_at = CURRENT_TIMESTAMP, is_default = false WHERE addressid = $1`, [addressID]);
                newID = (await conn.query(
                    `INSERT INTO addresses (addresstype, contactnumber, addressline1, addressline2, city, state, country, postalcode, username, userid, is_default)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING addressid`, [...values.slice(0, 9), userID, cur.is_default])).rows[0].addressid;
            } else {
                await conn.query(
                    `UPDATE addresses SET addresstype = $1, contactnumber = $2, addressline1 = $3, addressline2 = $4, city = $5, state = $6, country = $7, postalcode = $8, username = $9
                     WHERE addressid = $10 AND userid = $11`, values);
            }
            await conn.query('COMMIT');
            res.status(200).json({ message: 'Address updated successfully', addressid: Number(newID) });
        } catch (error) {
            await conn.query('ROLLBACK').catch(() => {});
            res.status(500).json({ message: 'Internal Server Error' });
        } finally {
            conn.release();
        }
    }
    else
    {
        return badRequest(res, result);
    }
});
// Add User Address
router.post('/user/insert/address',insertAddressSchema, async (req: Request, res: Response) => {
    const result = validationResult(req);
    if(result.isEmpty()){
        const { addressType, contactNumber, addressLine1, addressLine2, city, state, country, postalCode, userName, userID } = matchedData(req);

        const authenticatedUserID = getAuthenticatedUserID(req);
        if (!authenticatedUserID || authenticatedUserID !== Number(userID)) {
            return res.status(403).json({ error: 'Forbidden' });
        }

        let is_default = false;
        const insertQuery = `
            INSERT INTO addresses (addresstype, userid, contactnumber, addressline1, addressline2, city, state, country, postalcode, username, is_default) 
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,$11)
            RETURNING addressid
        `;
        const checkQuery = `SELECT addressid FROM addresses WHERE userid = $1 AND deleted_at IS NULL`;
    
        try {
            const response = await client.query(checkQuery,[userID]);
            if(response.rows.length===0) is_default=true;
            const values = [addressType, userID, contactNumber, addressLine1, addressLine2, city, state, country, postalCode, userName,is_default];
            const inserted = await client.query(insertQuery, values);
            res.status(200).json({ message: 'Address added successfully',addressid:inserted.rows[0].addressid });
        } catch (error) {
            res.status(500).json({ message: 'Internal Server Error' });
        }
    }else
    {
        return badRequest(res, result);
    }
});

// Delete User Address
router.delete('/user/delete/address',defaultUpdateSchema, async (req: Request, res: Response) => {
    const result = validationResult(req);
    if(result.isEmpty()){
        const { addressID, userID } = matchedData(req);

        const authenticatedUserID = getAuthenticatedUserID(req);
        if (!authenticatedUserID || authenticatedUserID !== Number(userID)) {
            return res.status(403).json({ error: 'Forbidden' });
        }

        try {
            const checkResult = await client.query(`SELECT is_default FROM addresses WHERE addressid = $1 AND userid = $2 AND deleted_at IS NULL`, [addressID, userID]);
            if (checkResult.rows.length === 0) {
                return res.status(404).json({ message: 'Address not found' });
            }
            if (checkResult.rows[0].is_default) {
                // The default can only go when it is the last one; otherwise another must take over first.
                const others = (await client.query(`SELECT 1 FROM addresses WHERE userid = $1 AND addressid <> $2 AND deleted_at IS NULL LIMIT 1`, [userID, addressID])).rowCount;
                if (others) return res.status(400).json({ message: 'Cannot delete the default address. Set another address as default first.' });
            }
            const used = (await client.query(`SELECT 1 FROM shipping WHERE addressid = $1 LIMIT 1`, [addressID])).rowCount;
            if (used) {
                // Past orders still ship to this row: retire it rather than delete it.
                await client.query(`UPDATE addresses SET deleted_at = CURRENT_TIMESTAMP, is_default = false WHERE addressid = $1 AND userid = $2`, [addressID, userID]);
            } else {
                await client.query(`DELETE FROM addresses WHERE addressid = $1 AND userid = $2`, [addressID, userID]);
            }
            res.status(200).json({ message: 'Address deleted successfully' });
        } catch (error) {
            res.status(500).json({ message: 'Internal Server Error' });
        }
    }else
    {
        return badRequest(res, result);
    }
});
router.post('/user/set-default-address',defaultUpdateSchema, async (req:Request, res:Response) => {
    const result = validationResult(req);
    if(result.isEmpty()){
        const { addressID, userID } = matchedData(req);

        const authenticatedUserID = getAuthenticatedUserID(req);
        if (!authenticatedUserID || authenticatedUserID !== Number(userID)) {
            return res.status(403).json({ error: 'Forbidden' });
        }

        const conn = await client.connect();
        try {
          await conn.query('BEGIN');
          await conn.query(
            `UPDATE addresses SET is_default = false WHERE userid = $1 AND is_default = true`,
            [userID]
          );
          await conn.query(
            `UPDATE addresses SET is_default = true WHERE addressid = $1 AND userid = $2 AND deleted_at IS NULL`,
            [addressID, userID]
          );
          await conn.query('COMMIT');
          res.sendStatus(200);
        } catch (error) {
          await conn.query('ROLLBACK');
          console.error('Error setting default address:', error);
          res.status(500).json({ error: 'Internal Server Error' });
        } finally {
          conn.release();
        }
    }else{
        return badRequest(res, result);
    }
});
router.post('/user/cart-quantity',cartQtyUpdate,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(result.isEmpty()){
        const {cartItemID,productID,userID,action} = matchedData(req);
        try {
            const incrementQuery = `UPDATE cartitems SET quantity = quantity + 1 WHERE userid = $1 AND cartitemid = $2 AND productid = $3 AND quantity < LEAST(99, (SELECT stock FROM products WHERE productid = $3))`;
            if(action==='increment'){
                const bumped = await client.query(incrementQuery,[userID,cartItemID,productID]);
                if(bumped.rowCount === 0) return res.status(409).json({error:'No more of this item is in stock'});
                return res.status(200).json({message:'Successfully incremented'});
            }else{
                // Check current quantity before decrementing
                const checkQuery = `SELECT quantity FROM cartitems WHERE userid = $1 AND cartitemid = $2 AND productid = $3`;
                const checkResult = await client.query(checkQuery,[userID,cartItemID,productID]);
                if(checkResult.rows.length === 0) {
                    return res.status(404).json({error:'Cart item not found'});
                }
                if(checkResult.rows[0].quantity <= 1) {
                    return res.status(400).json({error:'Quantity cannot be less than 1'});
                }
                const decrementQuery = `UPDATE cartitems SET quantity = quantity - 1 WHERE userid = $1 AND cartitemid = $2 AND productid = $3`;
                await client.query(decrementQuery,[userID,cartItemID,productID]);
                return res.status(200).json({message:'Successfully decremented'});
            }
        } catch (error) {
            res.status(500).json({error:'Faced an error while updating'});
        }
    }else{
        res.status(400).json({error:'Validation Error'})
    }
})
export default router;
