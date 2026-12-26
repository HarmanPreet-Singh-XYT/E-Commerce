import { addressRules, PHONE_RE } from './addressRules';
import { checkSchema } from "../lib/expressValidator";
const customValidation = (value:any, { req, location, path }:{req:any,location:any,path:any}) => {
    if (value === 'false') {
        return true; // Skip validation if 'false'
    }
    return value; // Continue with other validations if not 'false'
};

const userUpdateSchema = checkSchema({
    currentPassword: {
        in: ['body'],
        optional: { options: { nullable: true, checkFalsy: true } },
        isString: true,
        isLength: { options: { max: 128 } },
    },
    code: {
        in: ['body'],
        optional: { options: { nullable: true, checkFalsy: true } },
        isString: true,
        trim: true,
        isLength: { options: { max: 20 } },
    },
    userName: {
        in: ['body'],
        custom: {
            options: customValidation
        },
        isLength: { options: { min: 2, max: 64 } },
        optional: { options: { nullable: true, checkFalsy: true } },
        isString: true,
        notEmpty: true,
        trim: true,
        errorMessage: 'The userName must be at least 2 characters'
    },
    email: {
        in: ['body'],
        custom: {
            options: customValidation
        },
        isLength: { options: { min: 5, max: 128 } },
        isEmail: { bail: true },
        matches: { options: /[@]/ },
        notEmpty: true,
        isString: true,
        optional: { options: { nullable: true, checkFalsy: true } },
        trim: true,
        errorMessage: 'The email must be at least 5 characters'
    },
    password: {
        in: ['body'],
        custom: {
            options: customValidation
        },
        isLength: { options: { min: 8, max: 32 } },
        notEmpty: true,
        isString: true,
        optional: { options: { nullable: true, checkFalsy: true } },
        trim: true,
        errorMessage: 'The password must be at least 8 characters'
    },
    mobile_number: { in: ['body'], optional: { options: { nullable: true, checkFalsy: true } }, isString: true, trim: true, matches: { options: PHONE_RE }, errorMessage: 'Enter a valid phone number (7-15 digits, an optional leading +)' },
    dob: {
        in: ['body'],
        custom: {
            options: customValidation
        },
        isDate: true,
        optional: { options: { nullable: true, checkFalsy: true } },
        trim: true,
        errorMessage: 'The date of birth must be a valid date'
    },
    userID: {
        in: ['body'],
        custom: {
            options: customValidation
        },
        isInt: true,
        isLength: { options: { min: 1, max: 10 } },
        notEmpty: true,
        isNumeric: true,
        trim: true,
        errorMessage: 'The userID must be provided and valid'
    }
});
const AddressUpdateSchema = checkSchema({
    userID: {
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true
    },
    addressID: {
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true,
        errorMessage:'Address ID must be provided'
    },
    ...addressRules(),
});
const insertAddressSchema = checkSchema({
    userID: {
        in: ['body'],
        isInt: true,
        isLength: { options: { min: 1, max: 10 } },
        notEmpty: true,
        isNumeric: true,
        trim: true,
        escape: true
    },
    ...addressRules(),
});
const defaultUpdateSchema = checkSchema({
    addressID: {
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true,
        errorMessage: 'Address ID must be an integer'
    },
    userID: {
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true,
        errorMessage: 'User ID must be an integer'
    }
});
const cartQtyUpdate = checkSchema({
    cartItemID:{
        in:['body'],
        errorMessage: 'The cartitemid must be provided correctly',
        isInt:true,
        toInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        trim:true,
        escape:true
    },
    productID:{
        in:['body'],
        errorMessage: 'The productid must be provided correctly',
        isInt:true,
        toInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        trim:true,
        escape:true
    },
    userID:{
        in: ['body'],
        isInt:true,
        isLength:{options:{min:1,max:10}},
        notEmpty:true,
        isNumeric:true,
        trim:true,
        escape:true,
        errorMessage: 'User ID must be an integer'
    },
    action:{
        in: ['body'],
        isString:true,
        isLength:{options:{min:9,max:9}},
        notEmpty:true,
        trim:true,
        escape:true,
        custom: {
            options: (value) => value ==='increment' || value ==='decrement',
            errorMessage: 'value must be increment or decrement'
        },
        errorMessage: 'User ID must be an integer'
    }
})
export {defaultUpdateSchema,AddressUpdateSchema,insertAddressSchema,userUpdateSchema,cartQtyUpdate}