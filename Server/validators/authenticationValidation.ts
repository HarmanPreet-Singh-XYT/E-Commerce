import { PHONE_RE } from './addressRules';
import { checkSchema } from '../lib/expressValidator'
const signUpSchema = checkSchema({
    userName: {
        errorMessage: 'The userName must be at least 2 characters',
        isLength: { options: { min: 2,max:64 } },
        notEmpty:true,
        isString:true,
        trim:true
    },
    email: {
        errorMessage: 'The email must be at least 5 characters',
        isLength: { options: { min: 5,max:128 } },
        isEmail:{bail:true},
        matches: { options: /[@]/ },
        notEmpty:true,
        isString:true,
        trim:true
    },
    password: {
        errorMessage: 'The password must be at least 8 characters',
        isLength: { options: { min: 8,max:32 } },
        notEmpty:true,
        isString:true,
        trim:true
    },
    referralCode: {
        in: ['body'],
        optional: { options: { values: 'falsy' } },
        isString: true,
        trim: true,
        toLowerCase: true,
        isLength: { options: { max: 16 } },
        matches: { options: /^[a-z0-9_-]{3,16}$/ },
        errorMessage: 'Invalid referral code'
    },
    mobile_number: { in: ['body'], isString: true, trim: true, matches: { options: PHONE_RE }, errorMessage: 'Enter a valid phone number (7-15 digits, an optional leading +)' },
    dob: {
        errorMessage: 'The number must be at least 10 digit and max 10 digit',
        isLength: { options: { min: 10,max:10 } },
        matches: { options: /[-]/ },
        escape:true,
        notEmpty:true,
        isString:true,
        isDate:true,
        trim:true
    },
    promotional:{
        errorMessage: 'The parameter must be either true or false',
        notEmpty:{bail:true},
        escape:true,
        isString:true,
        isLength:{options:{min:4,max:5}},
        trim:true
    }
},['body','params']);
const signInSchema = checkSchema({
    email: {
        errorMessage: 'The email must be at least 5 characters',
        isLength: { options: { min: 5,max:128 } },
        isEmail:{bail:true},
        matches: { options: /[@]/ },
        notEmpty:true,
        isString:true,
        trim:true
    },
    password: {
        errorMessage: 'The password must be at least 8 characters',
        isLength: { options: { min: 8,max:32 } },
        notEmpty:true,
        isString:true,
        trim:true
    },
    remember:{
        errorMessage: 'The parameter must be either true or false',
        notEmpty:{bail:true},
        escape:true,
        isString:true,
        isLength:{options:{min:4,max:5}},
        trim:true
    }
},['body','params']);
const tokenSchema = checkSchema({
    token:{
        errorMessage: 'The token must be provided',
        notEmpty:{bail:true},
        isJWT:{bail:true},
        escape:true,
    }
},['body']);
const googleAuthSchema = checkSchema({
    code:{
        errorMessage: 'The code must be provided',
        isString:true,
        exists:true,
        trim:true,
    }
},['body']);
const googleCompleteSchema = checkSchema({
    signupToken: { in: ['body'], isString: true, notEmpty: true, isLength: { options: { max: 2000 } } },
    mobile_number: { in: ['body'], isString: true, trim: true, matches: { options: PHONE_RE }, errorMessage: 'Enter a valid phone number (7-15 digits, an optional leading +)' },
    dob: { in: ['body'], isString: true, trim: true, isDate: true, isLength: { options: { min: 10, max: 10 } } },
    promotional: { in: ['body'], optional: true },
}, ['body']);
export {googleCompleteSchema, signInSchema, signUpSchema, tokenSchema, googleAuthSchema}