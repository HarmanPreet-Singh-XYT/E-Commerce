import { getConfig } from '../lib/config';
import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import { createProductColorSchema, createProductImageSchema, createProductSchema, createProductSizeSchema, createReviewSchema, deleteReviewSchema, editReviewSchema, getReviewSchema, productIDSchema } from '../validators/productsValidation';
import { matchedData, validationResult } from 'express-validator';
const router = express.Router();
async function calculateStarAverage(productID:string){
    const query = `SELECT rating FROM reviews WHERE productid = $1`
    const ratingQuery = `UPDATE productparams SET stars = $2 WHERE productid = $1`
    try {
        const result = await client.query(query,[productID])
        if(result.rows.length===0) {
            await client.query(ratingQuery,[productID,0]);
            return;
        }
        const totalStars = result.rows.reduce((sum, review) => sum + review.rating, 0);
        const totalReviews = result.rows.length;
        const averageStars = totalStars / totalReviews;
        await client.query(ratingQuery,[productID,averageStars]);
        return;
    } catch (error) {
        console.error(error);
        return;
    }
};
router.post('/product/create',createProductSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(!result.isEmpty()) return res.status(400).json({ message: 'Validation error', errors: result.array() });
    const {title,description,price,discount,stock,tags,imgLink,imgAlt,isSale,isNew,isDiscount,categoryID} = matchedData(req);
    const conn = await client.connect();
    try {
        await conn.query('BEGIN');
        const product = await conn.query(
            `INSERT INTO products (title, description, categoryid, price, discount, stock, tags) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING productid`,
            [title,description,categoryID,price,discount,stock,tags]);
        const productID = product.rows[0].productid;
        const image = await conn.query(
            `INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1, $2, $3, $4) RETURNING imageid`,
            [productID,imgLink,imgAlt,true]);
        await conn.query(`UPDATE products SET imgid = $2 WHERE productid = $1`,[productID,String(image.rows[0].imageid)]);
        await conn.query(`INSERT INTO productparams (productid, issale, isnew, isdiscount) VALUES ($1, $2, $3, $4)`,[productID,isSale,isNew,isDiscount]);
        await conn.query('COMMIT');
        return res.status(200).json({message:'Product Added Successfully',productID});
    } catch (error) {
        await conn.query('ROLLBACK');
        return res.status(500).json({message:'Internal Server Error'});
    } finally {
        conn.release();
    }
    });
router.post('/product/create/image',createProductImageSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(!result.isEmpty()) return res.status(400).json({ message: 'Validation error', errors: result.array() });
    const {productID,imgLink,imgAlt} = matchedData(req);
    const productImagesQuery = `INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1, $2, $3, $4)`;
    try {
        await client.query(productImagesQuery,[productID,imgLink,imgAlt,false]);
        res.status(200).json({message:'Image Added Successfully'});
    } catch (error) {
        res.status(500).json({message:'Internal Server Error'});
    }
});
router.post('/product/create/size',createProductSizeSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(!result.isEmpty()) return res.status(400).json({ message: 'Validation error', errors: result.array() });
    const {productID,sizeName,inStock} = matchedData(req);
    const productSizesQuery = `INSERT INTO productsizes (productid,sizename,instock) VALUES ($1, $2, $3)`;
    try {
        await client.query(productSizesQuery,[productID,sizeName,inStock]);
        res.status(200).json({message:'Size Added Successfully'});
    } catch (error) {
        res.status(500).json({message:'Internal Server Error'});
    }
});
router.post('/product/create/color',createProductColorSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(!result.isEmpty()) return res.status(400).json({ message: 'Validation error', errors: result.array() });
    const {productID,colorName,colorClass} = matchedData(req);
    const productColorsQuery = `INSERT INTO productcolors (productid, colorname, colorclass) VALUES ($1, $2, $3)`;
    try {
        await client.query(productColorsQuery,[productID,colorName,colorClass]);
        res.status(200).json({message:'Color Added Successfully'});
    } catch (error) {
        res.status(500).json({message:'Internal Server Error'});
    }
});
async function review(productID:string){
    try {
        const result = await client.query(`SELECT reviews.reviewid,reviews.userid,reviews.rating,reviews.title,reviews.comment,reviews.reply_text,reviews.replied_at,users.username,reviews.createdat,productparams.stars AS productstars FROM reviews INNER JOIN users ON users.userid = reviews.userid INNER JOIN productparams ON reviews.productid = productparams.productid WHERE reviews.productid = $1 ORDER BY reviews.createdat DESC, reviews.reviewid DESC LIMIT 10`,[productID])
        if (result.rows.length === 0) {
            return [0,[],{1:0,2:0,3:0,4:0,5:0}];
        }
        // The list is capped at 10, but the count shown to shoppers must be the real total.
        const total = (await client.query(`SELECT COUNT(*)::int AS n FROM reviews WHERE productid = $1`,[productID])).rows[0].n;
        // Star histogram over every review, not just the ten shown.
        const dist = (await client.query(`SELECT rating, COUNT(*)::int AS n FROM reviews WHERE productid = $1 GROUP BY rating`,[productID])).rows;
        const counts: Record<number, number> = {1:0,2:0,3:0,4:0,5:0};
        for (const r of dist) counts[Math.min(5, Math.max(1, Math.round(Number(r.rating))))] += r.n;
        return [total,result.rows,counts];
    } catch (error) {
        console.error(error)
        return [0,[],{1:0,2:0,3:0,4:0,5:0}];
    }
    
}
async function getColors(productID:string){
    try {
        const result = await client.query(`SELECT colorid,colorname,colorclass,(stock IS NULL OR stock > 0) AS instock FROM productcolors WHERE productid = $1 ORDER BY colorid`,[productID])
        if (result.rows.length === 0) {
            return [];
        }
        return result.rows;
    } catch (error) {
        return [];
    }
    
}
async function getSizes(productID:string){
    try {
        const result = await client.query(`SELECT sizeid,sizename,(instock AND (stock IS NULL OR stock > 0)) AS instock FROM productsizes WHERE productid = $1 ORDER BY sizeid`,[productID])
        if (result.rows.length === 0) {
            return [];
        }
        return result.rows;
    } catch (error) {
        return [];
    }
}
async function getImages(productID:string){
    try {
        const result = await client.query(`SELECT imageid,imglink,imgalt FROM productimages WHERE productid = $1`,[productID])
        if (result.rows.length === 0) {
            return [];
        }
        return result.rows;
    } catch (error) {
        return [];
    }
}
router.get('/product/:productID',productIDSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req)
    if(result.isEmpty()){
        const {productID} = matchedData(req);
        try {
            const result = await client.query(`SELECT products.productid,products.title,products.description,products.stock,products.discount,products.price,products.categoryid,products.preorder_enabled,to_char(products.preorder_release_date,'YYYY-MM-DD') AS preorder_release_date,products.preorder_deposit_percent,products.price_on_request,productparams.stars,productimages.imglink,productimages.imgalt,sellers.company_name,products.seller_id,categories.name AS categoryname,categories.maincategory,
                (SELECT ROUND(AVG(r.rating)::numeric,2) FROM reviews r JOIN products sp ON sp.productid = r.productid WHERE sp.seller_id = products.seller_id) AS seller_rating,
                (SELECT COUNT(*)::int FROM reviews r JOIN products sp ON sp.productid = r.productid WHERE sp.seller_id = products.seller_id) AS seller_reviews
                FROM products
                INNER JOIN productparams ON products.productid = productparams.productid 
                INNER JOIN productimages ON productimages.productid = products.productid 
                LEFT JOIN sellers ON sellers.seller_id = products.seller_id
                LEFT JOIN categories ON products.categoryid = categories.categoryid
                WHERE products.productid = $1 AND products.archived_at IS NULL AND products.online_store AND productimages.isprimary = true`,[productID]
            );
            const assignedData = result.rows[0];
            if (!assignedData) {
                return res.status(404).json({message:'Not Found'});
            }
            const [colors,sizes,images] = await Promise.all([
                getColors(productID),
                getSizes(productID),
                getImages(productID)
            ])
            const [reviewCounts,reviews,ratingcounts] = await review(productID);
            const specs = (await client.query(`SELECT group_name AS "group", label, value FROM product_specs WHERE productid = $1 ORDER BY sort_order, specid`, [productID])).rows;
            const rules = (await client.query(
                `SELECT b.name AS brand, b.slug AS brandslug, p.final_sale, COALESCE(p.return_window_days, $2) AS return_days
                 FROM products p LEFT JOIN brands b ON b.brandid = p.brandid WHERE p.productid = $1`,[productID,getConfig().returnWindowDays])).rows[0];
            const data = {
                brand:rules?.brand ?? null,
                brandslug:rules?.brandslug ?? null,
                finalsale:!!rules?.final_sale,
                returndays:rules?.final_sale ? 0 : Number(rules?.return_days ?? 0),
                productid:assignedData.productid,
                title:assignedData.title,
                description:assignedData.description,
                stock:assignedData.stock,
                discountedprice:assignedData.discount,
                price:assignedData.price,
                preorder:!!assignedData.preorder_enabled,
                preorderrelease:assignedData.preorder_release_date ? String(assignedData.preorder_release_date).slice(0, 10) : null,
                preorderdeposit:assignedData.preorder_deposit_percent === null ? null : Number(assignedData.preorder_deposit_percent),
                priceonrequest:!!assignedData.price_on_request,
                stars:assignedData.stars,
                seller:assignedData.company_name,
                sellerid:assignedData.seller_id,
                sellerrating:assignedData.seller_rating === null ? null : Number(assignedData.seller_rating),
                sellerreviews:Number(assignedData.seller_reviews ?? 0),
                specs,
                reviewcount:reviewCounts,
                categories:{subcategory:assignedData.categoryname,maincategory:assignedData.maincategory},
                imglink:assignedData.imglink,
                imgalt:assignedData.imgalt,
                imgcollection:images,
                colors:colors,
                sizes:sizes,
                // Colour + size pairs that are sold out, so the page can grey them out as the shopper chooses.
                soldOut:(await client.query(`SELECT colorid, sizeid FROM product_variants WHERE productid = $1 AND stock = 0`,[productID])).rows.map((v:{colorid:number,sizeid:number})=>[v.colorid,v.sizeid]),
                // Other things from the same category: well-rated and in stock first.
                related:assignedData.categoryid ? (await client.query(
                    `SELECT p.productid, p.title, p.price, p.discount, p.stock, COALESCE(pp.stars, 0) AS stars, i.imglink, i.imgalt
                     FROM products p JOIN productparams pp ON pp.productid = p.productid JOIN productimages i ON i.productid = p.productid AND i.isprimary
                     WHERE p.categoryid = $1 AND p.productid <> $2 AND p.archived_at IS NULL AND p.online_store AND p.stock > 0
                     ORDER BY COALESCE(pp.stars, 0) DESC, COALESCE(pp.sold, 0) DESC, p.productid DESC LIMIT 8`,[assignedData.categoryid,productID])).rows : [],
                // Pairings priced differently from the product's own selling price: [colorid, sizeid, price].
                variantPrices:(await client.query(`SELECT colorid, sizeid, price FROM product_variants WHERE productid = $1 AND price IS NOT NULL`,[productID])).rows.map((v:{colorid:number,sizeid:number,price:string})=>[v.colorid,v.sizeid,Number(v.price)]),
                reviews,
                ratingcounts
            }
            const updateViewQuery = `UPDATE productparams SET views = views + 1 WHERE productid = $1`
            await client.query(updateViewQuery,[productID])
            res.status(200).json({data});
        } catch (error) {
            res.status(404).json({message:'Not Found'});
        }
    }else
    {
        res.status(500).json({ message: 'Validation error' });
    }
});
router.post('/review/create',createReviewSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req)
    if(result.isEmpty()){
        const {userID,productID,rating,title,comment} = matchedData(req);
        const checkQuery = `SELECT reviewid FROM reviews WHERE userid = $1 AND productid = $2`;
        const checkValue = [userID,productID];
        try {
            const response = await client.query(checkQuery,checkValue);
            if(response.rows.length > 0){
                return res.status(409).json({message:'Review Already Exists'})
            }
        } catch (error) {
            return res.status(500).json({error:'Server Error'});
        }
        const orderCheck = `SELECT orders.userid,orderitems.productid FROM orders INNER JOIN orderitems ON orders.orderid = orderitems.orderid WHERE orders.orderstatus = 'Delivered' AND orders.userid = $1 AND orderitems.productid = $2`;
        const orderValue = [userID,productID];
        try {
            const response = await client.query(orderCheck,orderValue);
            if(response.rows.length === 0){
                return res.status(403).json({message:'You can review a product once your order has been delivered'})
            }
        } catch (error) {
            return res.status(500).json({error:'Server Error'});
        }
        const already = await client.query(`SELECT 1 FROM reviews WHERE userid = $1 AND productid = $2`, [userID, productID]);
        if (already.rowCount) return res.status(409).json({message:'You have already reviewed this product'});
        const query = `INSERT INTO reviews (userid,productid,rating,title,comment) VALUES ($1,$2,$3,$4,$5)`;
        const value = [userID,productID,rating,title,comment];
        try {
            await client.query(query,value);
            await calculateStarAverage(productID);
            const updateViewQuery = `UPDATE productparams SET rating = rating + 1 WHERE productid = $1`
            await client.query(updateViewQuery,[productID])
            res.status(200).json({message:'Review Successfully Created'})
        } catch (error) {
            res.status(500).json({error:'Server Error'});
        }
    }else
    {
        res.status(500).json({ message: 'Validation error' });
    }
});
router.patch('/review/edit',editReviewSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(result.isEmpty()){
        const {reviewID,userID,productID,rating,title,comment} = matchedData(req);
        const checkQuery = `SELECT reviewid FROM reviews WHERE userid = $1 AND productid = $2 AND reviewid = $3`;
        const checkValue = [userID,productID,reviewID];
        try {
            const response = await client.query(checkQuery,checkValue);
            if(response.rows.length===0){
                return res.status(404).json({message:'Review Does Not Exist'})
            }
        } catch (error) {
            return res.status(500).json({error:'Server Error'});
        }
        const query = `UPDATE reviews SET rating = $1, comment = $2, title = $3 WHERE productid = $4 AND userid = $5 AND reviewid = $6`;
        const value = [rating,comment,title,productID,userID,reviewID];
        try {
            await client.query(query,value);
            await calculateStarAverage(productID);
            return res.status(200).json({message:'Review Successfully Updated'})
        } catch (error) {
            return res.status(500).json({error:'Server Error'});
        }
    }else
    {
        res.status(500).json({ message: 'Validation error' });
    }
});
router.delete('/review/delete',deleteReviewSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(result.isEmpty()){
        const {reviewID,userID,productID} = matchedData(req);
        const checkQuery = `SELECT reviewid FROM reviews WHERE userid = $1 AND productid = $2 AND reviewid = $3`;
        const checkValue = [userID,productID,reviewID];
        try {
            const response = await client.query(checkQuery,checkValue);
            if(response.rows.length===0){
                return res.status(404).json({message:'Review Does Not Exist'})
            }
        } catch (error) {
            return res.status(500).json({error:'Server Error'});
        }
        const query = `DELETE FROM reviews WHERE userid = $1 AND productid = $2 AND reviewid = $3`;
        const value = [userID,productID,reviewID];
        try {
            await client.query(query,value);
            await calculateStarAverage(productID);
            const updateViewQuery = `UPDATE productparams SET rating = rating - 1 WHERE productid = $1`
            await client.query(updateViewQuery,[productID])
            res.status(200).json({message:'Review Successfully Deleted'})
        } catch (error) {
            res.status(500).json({error:'Server Error'});
        }
    }else
    {
        res.status(500).json({ message: 'Validation error' });
    }
});
router.get('/reviews/:productID', getReviewSchema,async (req: Request, res: Response) => {
    const result = validationResult(req);
    if(result.isEmpty()){
        const { productID } = matchedData(req);
        try {
            // Ordering is chosen from a fixed allow-list, never interpolated from the query string.
            const sort = String((req.query as any).sort ?? 'recent');
            const orderBy = sort === 'highest' ? 'reviews.rating DESC, reviews.createdat DESC, reviews.reviewid DESC'
                : sort === 'lowest' ? 'reviews.rating ASC, reviews.createdat DESC, reviews.reviewid DESC'
                : sort === 'oldest' ? 'reviews.createdat ASC, reviews.reviewid ASC'
                : 'reviews.createdat DESC, reviews.reviewid DESC';
            const rating = Number((req.query as any).rating);
            const ratingFilter = Number.isInteger(rating) && rating >= 1 && rating <= 5 ? 'AND reviews.rating = $2' : '';
            const args: unknown[] = ratingFilter ? [productID, rating] : [productID];
            const result = await client.query(
                `SELECT 
                    reviews.reviewid, reviews.userid, reviews.rating, 
                    reviews.title, reviews.comment, reviews.reply_text, reviews.replied_at, users.username, 
                    reviews.createdat, productparams.stars AS productstars 
                FROM reviews 
                INNER JOIN users ON users.userid = reviews.userid 
                INNER JOIN productparams ON reviews.productid = productparams.productid 
                WHERE reviews.productid = $1 ${ratingFilter}
                ORDER BY ${orderBy}`,
                args
            );
            
            if (result.rows.length === 0) {
                return res.status(200).json({ data: [] });
            }
    
            res.status(200).json({ data: result.rows });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: 'Internal Server Error' });
        }
    }else
    {
        res.status(500).json({ message: 'Validation error' });
    }
});
export default router;