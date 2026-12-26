import { addressRules } from './addressRules';
import { checkSchema } from "../lib/expressValidator";
const userIDSchema = checkSchema({
    userID:{
        errorMessage: 'The userID must be provided',
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    }
},['body','params']);
const userTokenSchema = checkSchema({
    userIDToken:{
        errorMessage: 'The token must be provided',
        notEmpty:{bail:true},
        isJWT:{bail:true},
        escape:true,
    }
},['body']);

const AddressInsertSchema = checkSchema({
    userID: {
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    ...addressRules(),
});
const cartItemSchema = checkSchema({
    userID: {
        in: ['body'],
        isInt:true,
        errorMessage: 'The userID must be provided',
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    productID: {
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:15}},
        errorMessage: 'The productID must be provided',
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    quantity: {
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:2}},
        errorMessage: 'The quantity must be provided',
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    sizeID: {
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:10}},
        errorMessage: 'The sizeID must be provided',
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    colorID: {
        in: ['body'],
        isInt:true,
        errorMessage: 'The colorID must be provided',
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    }
});
const cartActionSchema = checkSchema({
    userID: {
        in: ['body'],
        isInt:true,
        errorMessage: 'The user ID must be provided',
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    cartItemID: {
        in: ['body'],
        errorMessage: 'The cart item id must be provided',
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    }
});
const wishlistActionSchema = checkSchema({
    userID: {
        in: ['body'],
        isInt:true,
        errorMessage: 'The wishlist item id must be provided',
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    wishlistItemID: {
        in: ['body'],
        isInt:true,
        errorMessage: 'The wishlist item id must be provided',
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    productID: {
        in: ['body'],
        errorMessage: 'The product id must be provided',
        isInt:true,
        isLength:{options:{min:1,max:15}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    }
});
const wishlistRemoveSchema = checkSchema({
    userID: {
        in: ['body'],
        errorMessage: 'The Wishlist ID must be provided',
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    wishlistItemID: {
        in: ['body'],
        errorMessage: 'The Wishlist ID must be provided',
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    }
});
const orderSchema = checkSchema({
    orderID: {
        in: ['params'],
        isInt:true,
        errorMessage: 'The OrderID must be provided',
        isLength:{options:{min:1,max:15}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    }
});

export {userIDSchema,userTokenSchema,AddressInsertSchema,cartActionSchema,cartItemSchema,wishlistActionSchema,wishlistRemoveSchema,orderSchema};