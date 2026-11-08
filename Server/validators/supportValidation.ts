import { checkSchema } from "express-validator";
import { PHONE_RE } from "./addressRules";


const contactSchema = checkSchema({
    name: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 2, max: 64 } }, errorMessage: 'Please enter your name' },
    email: {
        in: ['body'],
        isLength: { options: { min: 5,max:128 } },
        escape:true,
        isEmail:{bail:true},
        matches: { options: /[@]/ },
        notEmpty:true,
        isString:true,
        trim:true
    },
    phone: { in: ['body'], isString: true, trim: true, matches: { options: PHONE_RE }, errorMessage: 'Enter a valid phone number (7-15 digits, an optional leading +)' },
    method: {
        in: ['body'],
        isString: true,
        notEmpty: true,
        isIn: {
            options: [['email', 'phone']],
            errorMessage: 'Method must be one of: email, phone'
        },
        escape:true,
        errorMessage: 'Method must be a non-empty string'
    },
    message: {
        in: ['body'],
        isString: true,
        notEmpty: true,
        isLength:{options:{min:0,max:1500}},
        escape:true,
        errorMessage: 'Message must be a non-empty string'
    }
});
export {contactSchema}