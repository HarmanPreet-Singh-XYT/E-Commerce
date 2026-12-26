import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import { categoryFilterSchema, categorySchema, filterSchema, getCategorySchema, getProductNameSchema, MainSubCategorySchema, ProductFilterSchema } from '../validators/siteDataValidation';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';
import { escapeLike, searchMatch, searchMatchAnyWord, searchRank } from '../lib/search';
const router = express.Router();
const articleTable = 'articles';
const categoryTable = 'categories';
const productTable = 'products';
router.get('/articles',async (req:Request,res:Response)=>{
    const query = `SELECT article_id, category, title, imglink, imgalt, author, published_date, content FROM ${articleTable} WHERE published_date IS NOT NULL ORDER BY published_date DESC`;
    try {
        const response = await client.query(query);
        res.status(200).json({data:response.rows});
    } catch (error) {
        res.status(500).json({error:'Server Error'});
    }
});
const fetchProducts = async (categoryid:number) => {
    const query = `SELECT products.productid,products.title,categories.name AS category,(SELECT b.name FROM brands b WHERE b.brandid = products.brandid) AS brand,products.price,products.discount,products.stock,productparams.stars,productparams.isnew,productparams.issale,productparams.isdiscount FROM products 
    INNER JOIN categories ON products.categoryid = categories.categoryid 
    INNER JOIN productparams ON products.productid = productparams.productid
    WHERE products.archived_at IS NULL AND products.online_store AND products.categoryid = $1`;
    try {
        const response = await client.query(query, [categoryid]);
        if (response.rows.length === 0) return [];

        const products = await Promise.all(
            response.rows.map(async (product) => {
                const productID = product.productid;

                const [colors, sizes, reviewCount,images] = await Promise.all([
                    getColors(productID),
                    getSizes(productID),
                    review(productID),
                    getImage(productID)
                ]);

                return {
                    ...product,
                    colors,
                    sizes,
                    reviewCount,
                    images
                };
            })
        );

        return products;
    } catch (error) {
        return [];
    }
};

/** Adds colours, sizes, review count and the primary image to product rows, as every storefront list shows them. */
export const enrichProducts = (rows: any[]) => Promise.all(rows.map(async product => {
    const [colors, sizes, reviewCount, images] = await Promise.all([getColors(product.productid), getSizes(product.productid), review(product.productid), getImage(product.productid)]);
    return { ...product, colors, sizes, reviewCount, images };
}));

const review = async (productID:number) => {
    try {
        const result = await client.query(
            `SELECT reviews.reviewid
             FROM reviews 
             INNER JOIN users ON users.userid = reviews.userid 
             WHERE productid = $1 `,
            [productID]
        );
        return result.rowCount === 0 ? 0 : result.rowCount;
    } catch (error) {
        return 0;
    }
};

const getColors = async (productID:number) => {
    try {
        const result = await client.query(
            `SELECT colorid, colorname, colorclass 
             FROM productcolors 
             WHERE productid = $1`,
            [productID]
        );
        return result.rows.length === 0 ? [] : result.rows;
    } catch (error) {
        return [];
    }
};

const getSizes = async (productID:number) => {
    try {
        const result = await client.query(
            `SELECT sizeid, sizename, instock 
             FROM productsizes 
             WHERE productid = $1`,
            [productID]
        );
        return result.rows.length === 0 ? [] : result.rows;
    } catch (error) {
        return [];
    }
};
const getImage = async (productID:number) => {
    try {
        const result = await client.query(
            `SELECT imageid, imglink, imgalt 
             FROM productimages 
             WHERE productid = $1 AND isprimary = true`,
            [productID]
        );
        return result.rows[0];
    } catch (error) {
        return {imageid:0,imglink:'',imgalt:''};
    }
};
// Product counts per category, for the home page tiles (so they never advertise items that aren't there).
router.get('/category-counts', async (_req: Request, res: Response) => {
    try {
        const r = await client.query(
            `SELECT c.maincategory, c.name, COUNT(p.productid)::int AS count
             FROM ${categoryTable} c LEFT JOIN products p ON p.categoryid = c.categoryid
             GROUP BY c.maincategory, c.name`);
        res.status(200).json({ data: r.rows });
    } catch (error) {
        res.status(500).json({ error: 'Server Error' });
    }
});
router.get('/category/:category',categorySchema,async (req:Request, res:Response) => {
    if(validationResult(req).isEmpty()){
        const { category } = matchedData(req);
        const query = `SELECT categoryid, name FROM ${categoryTable} WHERE maincategory = $1`;
        const value = [category.toUpperCase()];
    
        try {
            const response = await client.query(query, value);
            const productsPromises = response.rows.map(each => fetchProducts(each.categoryid));
            const products = await Promise.all(productsPromises);
    
            const data = {
                categories: response.rows,
                products: products.flat() // Flatten the array of products
            };
    
            res.status(200).json({ data });
        } catch (error) {
            res.status(500).json({ error: 'Server Error' });
        }
    }else res.status(400).json({error:'Validation Error'})
});
const fetchFilteredProducts = async (minPrice:string,maxPrice:string,categoryID:number,minRating:string) => {
    const query = `SELECT products.productid,products.title,categories.name AS category,(SELECT b.name FROM brands b WHERE b.brandid = products.brandid) AS brand,products.price,products.discount,products.stock,productparams.stars,productparams.isnew,productparams.issale,productparams.isdiscount FROM products 
    INNER JOIN categories ON products.categoryid = categories.categoryid 
    INNER JOIN productparams ON products.productid = productparams.productid
    WHERE products.archived_at IS NULL AND products.online_store AND products.categoryid = $1 AND products.discount >= $2 AND products.discount <= $3 AND productparams.stars >= $4`;
    try {
        const response = await client.query(query, [categoryID,minPrice,maxPrice,minRating]);
        if (response.rows.length === 0) return [];

        const products = await Promise.all(
            response.rows.map(async (product) => {
                const productID = product.productid;

                const [colors, sizes, reviewCount,images] = await Promise.all([
                    getColors(productID),
                    getSizes(productID),
                    review(productID),
                    getImage(productID)
                ]);

                return {
                    ...product,
                    colors,
                    sizes,
                    reviewCount,
                    images
                };
            })
        );

        return products;
    } catch (error) {
        return [];
    }
};
router.get('/filter/category/:minPrice/:maxPrice/:categoryID/:minRating/:categoryName',filterSchema,async (req:Request,res:Response)=>{
    const result = validationResult(req);
    if(result.isEmpty()){
        const {minPrice,maxPrice,categoryID,minRating,categoryName} = matchedData(req);
        try {
            const query = `SELECT products.productid,products.title,categories.name AS category,(SELECT b.name FROM brands b WHERE b.brandid = products.brandid) AS brand,products.price,products.discount,products.stock,productparams.stars,productparams.isnew,productparams.issale,productparams.isdiscount FROM products 
            INNER JOIN categories ON products.categoryid = categories.categoryid 
            INNER JOIN productparams ON products.productid = productparams.productid
            WHERE products.archived_at IS NULL AND products.online_store AND products.categoryid = $1 AND products.price >= $2 AND products.price <= $3 AND productparams.stars >= $4`;
            if(categoryID!=0){
                const response = await client.query(query, [categoryID,minPrice,maxPrice,minRating])
                if (response.rows.length === 0) return res.status(200).json({data:[]});
    
                const products = await Promise.all(
                response.rows.map(async (product) => {
                    const productID = product.productid;
    
                    const [colors, sizes, reviewCount,images] = await Promise.all([
                        getColors(productID),
                        getSizes(productID),
                        review(productID),
                        getImage(productID)
                    ]);
    
                    return {
                        ...product,
                        colors,
                        sizes,
                        reviewCount,
                        images
                    };
                    
                }));
                res.status(200).json({data:products});
            } else {
                const query = `SELECT categoryid, name FROM ${categoryTable} WHERE maincategory = $1`;
                const value = [categoryName.toUpperCase()];
                const response = await client.query(query, value);
                const productsPromises = response.rows.map(each => fetchFilteredProducts(minPrice,maxPrice,each.categoryid,minRating));
                const products = await Promise.all(productsPromises);
                res.status(200).json({data:products.flat()});
            } 
        } catch (error) {
            res.status(500).json({error:'failed'});
        }
    }else {
        res.status(400).json({error:'Validation Error'})
    }
    
});
router.get('/filter/category-only/:categoryID/:categoryName',getCategorySchema,async (req:Request,res:Response)=>{
    if(validationResult(req).isEmpty()){
        const {categoryID,categoryName} = matchedData(req);
        try {
            const query = `SELECT products.productid,products.title,categories.name AS category,(SELECT b.name FROM brands b WHERE b.brandid = products.brandid) AS brand,products.price,products.discount,products.stock,productparams.stars,productparams.isnew,productparams.issale,productparams.isdiscount FROM products 
            INNER JOIN categories ON products.categoryid = categories.categoryid 
            INNER JOIN productparams ON products.productid = productparams.productid
            WHERE products.archived_at IS NULL AND products.online_store AND products.categoryid = $1`;
            if(categoryID!=0){
                const response = await client.query(query, [categoryID])
                if (response.rows.length === 0) return res.status(200).json({data:[]});
    
                const products = await Promise.all(
                response.rows.map(async (product) => {
                    const productID = product.productid;
    
                    const [colors, sizes, reviewCount,images] = await Promise.all([
                        getColors(productID),
                        getSizes(productID),
                        review(productID),
                        getImage(productID)
                    ]);
    
                    return {
                        ...product,
                        colors,
                        sizes,
                        reviewCount,
                        images
                    };
                    
                }));
                res.status(200).json({data:products});
            } else {
                const query = `SELECT categoryid, name FROM ${categoryTable} WHERE maincategory = $1`;
                const value = [categoryName.toUpperCase()];
                const response = await client.query(query, value);
                const productsPromises = response.rows.map(each => fetchProducts(each.categoryid));
                const products = await Promise.all(productsPromises);
                res.status(200).json({data:products.flat()});
            } 
        } catch (error) {
            res.status(500).json({error:'Failed'});
        }
    }else res.status(400).json({error:'Validation Error'})
    
});
async function searchProducts(productName:string){
    const term = escapeLike(productName);
    const query = `SELECT products.productid, products.title, categories.name AS category,(SELECT b.name FROM brands b WHERE b.brandid = products.brandid) AS brand, 
        products.price, products.discount,products.stock, productparams.stars, 
        productparams.isnew, productparams.issale, productparams.isdiscount 
        FROM products 
        INNER JOIN categories ON products.categoryid = categories.categoryid 
        INNER JOIN productparams ON products.productid = productparams.productid
        WHERE products.archived_at IS NULL AND products.online_store AND ${searchMatch('products', '$1')}
        ORDER BY ${searchRank('products', '$1')}`;
    try {
        const response = await client.query(query, [term]);
        if (response.rows.length === 0) return [];

        const products = await Promise.all(
            response.rows.map(async (product) => {
                const productID = product.productid;

                const [colors, sizes, reviewCount,images] = await Promise.all([
                    getColors(productID),
                    getSizes(productID),
                    review(productID),
                    getImage(productID)
                ]);

                return {
                    ...product,
                    colors,
                    sizes,
                    reviewCount,
                    images
                };
            })
        );

        return products;
    } catch (error) {
        return [];
    }
}
async function searchFilteredProducts(productName:string,minPrice:string,maxPrice:string,rating:string){
    const term = escapeLike(productName);
    const query = `SELECT products.productid, products.title, categories.name AS category,(SELECT b.name FROM brands b WHERE b.brandid = products.brandid) AS brand, 
       products.price, products.discount,products.stock, productparams.stars, 
       productparams.isnew, productparams.issale, productparams.isdiscount 
        FROM products 
        INNER JOIN categories ON products.categoryid = categories.categoryid 
        INNER JOIN productparams ON products.productid = productparams.productid
        WHERE products.archived_at IS NULL AND products.online_store AND products.discount >= $2 
        AND products.discount <= $3 
        AND productparams.stars >= $4 
        AND ${searchMatch('products', '$1')}
        ORDER BY ${searchRank('products', '$1')}`;
    try {
        const response = await client.query(query, [term,minPrice,maxPrice,rating]);
        if (response.rows.length === 0) return [];

        const products = await Promise.all(
            response.rows.map(async (product) => {
                const productID = product.productid;

                const [colors, sizes, reviewCount,images] = await Promise.all([
                    getColors(productID),
                    getSizes(productID),
                    review(productID),
                    getImage(productID)
                ]);

                return {
                    ...product,
                    colors,
                    sizes,
                    reviewCount,
                    images
                };
            })
        );

        return products;
    } catch (error) {
        return [];
    }
}
/**
 * Fallback when the phrase found nothing: match any of the words on a word boundary.
 * Used instead of re-running the substring match per word, which let a common word
 * like "at" pull in half the catalogue and report a nonsense search as successful.
 */
async function searchAnyWord(words: string[], filters?: {minPrice:string,maxPrice:string,rating:string}){
    const { sql, params } = searchMatchAnyWord('products', words.map(w => w.toLowerCase()).filter(w => w.length > 1));
    if (sql === 'false' || params.length === 0) return [];
    const args: unknown[] = [...params];
    let extra = '';
    if (filters) {
        args.push(filters.minPrice, filters.maxPrice, filters.rating);
        extra = ` AND products.discount >= $${args.length - 2} AND products.discount <= $${args.length - 1} AND productparams.stars >= $${args.length}`;
    }
    try {
        const response = await client.query(
            `SELECT products.productid, products.title, categories.name AS category,(SELECT b.name FROM brands b WHERE b.brandid = products.brandid) AS brand,
             products.price, products.discount,products.stock, productparams.stars,
             productparams.isnew, productparams.issale, productparams.isdiscount
             FROM products
             INNER JOIN categories ON products.categoryid = categories.categoryid
             INNER JOIN productparams ON products.productid = productparams.productid
             WHERE products.archived_at IS NULL AND products.online_store AND ${sql}${extra}
             ORDER BY (products.stock > 0) DESC, products.title`, args);
        return await Promise.all(response.rows.map(async product => ({
            ...product,
            colors: await getColors(product.productid),
            sizes: await getSizes(product.productid),
            reviewCount: await review(product.productid),
            images: await getImage(product.productid),
        })));
    } catch { return []; }
}

const removeDuplicates = (products: any[]) => {
    const seen = new Set();
    return products.filter(product => {
      const duplicate = seen.has(product.productid);
      seen.add(product.productid);
      return !duplicate;
    });
};
// Live suggestions while typing: a handful of products whose title contains the text, closest matches first.
router.get('/search/suggest',keyedLimiter(120,60,req=>clientIp(req),'Please slow down.'),checkSchema({q:{in:['query'],isString:true,trim:true,isLength:{options:{min:2,max:100}}}}),async(req:Request,res:Response)=>{
    if(!validationResult(req).isEmpty()) return res.json({suggestions:[]});
    const q = escapeLike((matchedData(req).q as string));
    try {
        // Suggestions are prefix-first: a shopper typing "shi" wants shirts, not
        // "sushi". Word matching and typo tolerance only fill the remaining slots.
        const rows = (await client.query(
            `SELECT p.productid, p.title, p.discount, i.imglink, i.imgalt FROM products p
             LEFT JOIN productimages i ON i.productid = p.productid AND i.isprimary
             WHERE p.archived_at IS NULL AND p.online_store AND ${searchMatch('p', '$1')}
             ORDER BY (p.title ILIKE $1 || '%') DESC, ${searchRank('p', '$1')}, p.title LIMIT 6`,[q])).rows;
        res.set('Cache-Control','public, max-age=30').json({suggestions:rows});
    } catch (error) { res.json({suggestions:[]}); }
});
router.get('/search/product/:productName',getProductNameSchema, async(req:Request,res:Response)=>{
    if(validationResult(req).isEmpty()){
        const {productName} = matchedData(req);
        try {
            // Search the phrase as typed first ("blue shirt"), so a product that matches
            // all the words wins over one that happens to match a single word. Only when
            // that finds nothing do we widen out to products matching any one word.
            const phrase = (productName as string).split('-').join(' ').trim();
            let uniqueProducts = await searchProducts(phrase);
            if (uniqueProducts.length === 0) uniqueProducts = await searchAnyWord((productName as string).split('-').filter(Boolean));
            // What shoppers search for, and what they find nothing for (Admin > Search insights).
            client.query(`INSERT INTO search_log (term, results) VALUES ($1,$2)`,[phrase.toLowerCase().slice(0,100),uniqueProducts.length]).catch(()=>{});
            res.status(200).json({data:uniqueProducts});
        } catch (error) {
            res.status(500).json({error:'Server Error'})
        }
    }else res.status(400).json({error:'Validation Error'})
});
router.get('/search/filtered-product/:productName/:minPrice/:maxPrice/:rating',ProductFilterSchema,async(req:Request,res:Response)=>{
    if(validationResult(req).isEmpty()){
        const {productName,minPrice,maxPrice,rating} = req.params as {productName:string,minPrice:string,maxPrice:string,rating:string};
        try {
            const phrase = productName.split('-').join(' ').trim();
            let uniqueProducts = await searchFilteredProducts(phrase,minPrice,maxPrice,rating);
            if (uniqueProducts.length === 0) uniqueProducts = await searchAnyWord(productName.split('-').filter(Boolean), {minPrice,maxPrice,rating});
            return res.status(200).json({data:uniqueProducts});
        } catch (error) {
            return res.sendStatus(500);
        }
    }else res.status(400).json({error:'Validation Error'})
    
});
// Helper function to capitalize the first letter of a string
const capitalizeFirstLetter = (string: string) => {
    return string.charAt(0).toUpperCase() + string.slice(1);
};
  
// Helper function to format subCategory
const formatSubCategory = (string: string) => {
    return string
    .split('-')
    .map(word => capitalizeFirstLetter(word))
    .join(' ');
};
router.get('/sub-category/:mainCategory/:subCategory',MainSubCategorySchema, async (req: Request, res: Response) => {
    if(validationResult(req).isEmpty()){
        const { mainCategory, subCategory } = matchedData(req);
  
        // Capitalize mainCategory
        const formattedMainCategory = mainCategory.toUpperCase();
      
        // Format subCategory
        const formattedSubCategory = formatSubCategory(subCategory);
        const query = `SELECT categoryid FROM categories WHERE maincategory = $1 AND name = $2`;
        try {
          // Assuming you have a function to query the database
          const queryCategory = await client.query(query,[formattedMainCategory,formattedSubCategory]);
          if(queryCategory.rows.length > 0) {
            const categoryID = queryCategory.rows[0].categoryid;
            const products = await fetchProducts(categoryID);
            return res.status(200).json({data:products,categoryid:categoryID});
          }
          res.status(200).json({data:[],categoryid:0});
        } catch (error) {
          console.error('Error fetching data:', error);
          return res.status(500).json({ error: 'Failed to fetch data' });
        }
    }else res.status(400).json({error:'Validation Error'})
});
router.get('/sub-category/filtered-product/:categoryID/:minPrice/:maxPrice/:rating',categoryFilterSchema,async(req:Request,res:Response)=>{
    if(validationResult(req).isEmpty()){
        const {categoryID,minPrice,maxPrice,rating} = matchedData(req);
        try {
            const products = await fetchFilteredProducts(minPrice,maxPrice,parseInt(categoryID),rating);
            res.status(200).json({data:products});
        } catch (error) {
            res.status(500).json({error:'Server Error'})
        }
    }else res.status(400).json({error:'Validation Error'})
});
export default router;