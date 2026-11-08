import { Response } from 'express';
import { validationResult } from 'express-validator';

/** 400 with the first problem in words and the list of failing fields, instead of an opaque 500. */
export const badRequest = (res: Response, result: ReturnType<typeof validationResult>) => {
  const errors = result.array();
  return res.status(400).json({
    error: String(errors[0]?.msg ?? 'Please check the details you entered'),
    fields: errors.map(e => (e as { path?: string }).path).filter(Boolean),
  });
};
