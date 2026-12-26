import { checkSchema as baseCheckSchema } from 'express-validator';
import type { Location, Schema } from 'express-validator';
import type { RequestHandler } from 'express';

export * from 'express-validator';

type CheckSchema = <T extends string>(schema: Schema<T>, defaultLocations?: Location[]) => RequestHandler[];

// checkSchema returns an array of ValidationChains, which Express accepts as route
// middleware. Typing it as RequestHandler[] lets TypeScript infer route params from
// the path instead of from express-validator's optional request shape.
export const checkSchema = baseCheckSchema as unknown as CheckSchema;
