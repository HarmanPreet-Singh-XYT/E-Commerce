"use server"
import { userClient } from '../../Helpers/backendClient';

type Result = { status: number; data?: any; error?: string };
const err = (error: any, fallback: string): Result => error.response
  ? { status: error.response.status, data: error.response.data, error: error.response.data?.error }
  : { status: 500, error: fallback };

/** Starts a card payment for the outstanding balance of a pre-order. */
export async function startBalancePayment(orderID: number): Promise<Result> {
  try {
    const r = await (await userClient()).post(`/api/user/orders/${orderID}/pay-balance`, {});
    return { status: r.status, data: r.data };
  } catch (error: any) { return err(error, 'Could not start the payment'); }
}

/** Verifies a confirmed balance payment with the API and marks the order settled. */
export async function confirmBalancePayment(orderID: number, paymentid: string): Promise<Result> {
  try {
    const r = await (await userClient()).post(`/api/user/orders/${orderID}/confirm-balance`, { paymentid });
    return { status: r.status, data: r.data };
  } catch (error: any) { return err(error, 'Could not confirm the payment'); }
}
