import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { getConfig } from '../lib/config';

/** The public seller-onboarding questionnaire (active steps only). */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };

router.get('/onboarding/steps', async (_req: Request, res: Response) => {
  try {
    const steps = (await client.query(
      `SELECT stepid, title, fields, required, sort_order FROM onboarding_steps WHERE active ORDER BY sort_order, stepid`)).rows;
    res.set('Cache-Control', 'public, max-age=60').json({ steps });
  } catch (err) { fail(res, err); }
});

/** Whether sellers can apply, whether a plan is required, and the plans to choose from. */
router.get('/vendor-config', async (_req: Request, res: Response) => {
  try {
    const cfg = getConfig();
    const plans = (await client.query(
      `SELECT planid, name, monthly_fee, commission_percent, product_limit, staff_limit, trial_days FROM vendor_plans WHERE active ORDER BY monthly_fee`)).rows;
    res.set('Cache-Control', 'no-store').json({ registrationOpen: cfg.vendorRegistrationOpen, requirePlan: cfg.vendorRequirePlan, plans });
  } catch (err) { fail(res, err); }
});

export default router;
