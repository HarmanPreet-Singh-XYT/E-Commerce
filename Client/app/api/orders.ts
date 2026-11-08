"use server"
import { userClient } from '../../Helpers/backendClient';
import { cookies } from 'next/headers';

async function ordersHandler() {
  const cookie = (await cookies()).get('sessionhold');
  if(cookie){
    try {
        const response = await (await userClient()).post(`/api/user/orders`, {});
        return {status:response.status,data:response.data}
    } catch (error: any) {
      if (error.response) {
        return { status: error.response.status, data: error.response.data };
      }
      return { status: 500, error: 'Internal Server Error' };
    }
  }else
    return {status:250,error: 'Cookie Not Found' };
};
async function orderDetailHandler(orderID:string) {
  const cookie = (await cookies()).get('sessionhold');
  if(cookie){
    try {
        const response = await (await userClient()).get(`/api/user/order-detail/${orderID}`);
        return {status:response.status,data:response.data}
    } catch (error: any) {
      if (error.response) {
        return { status: error.response.status, data: error.response.data };
      }
      return { status: 404, error: 'Internal Server Error' };
    }
  }else
    return {status:500,error: 'Cookie Not Found' };
};

async function postWithSession(path:string, body:object) {
  const cookie = (await cookies()).get('sessionhold');
  if(!cookie) return {status:500,error: 'Cookie Not Found' };
  try {
    const response = await (await userClient()).post(path, body);
    return {status:response.status,data:response.data}
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, error: 'Internal Server Error' };
  }
}
async function orderTimelineHandler(orderID:number|string) { return postWithSession('/api/user/orders/timeline', {orderID}); }
async function cancelOrderHandler(orderID:number|string) { return postWithSession('/api/user/orders/cancel', {orderID}); }
async function requestReturnHandler(orderID:number|string, reason:string) { return postWithSession('/api/user/returns', {orderID, reason}); }
export {ordersHandler,orderDetailHandler,orderTimelineHandler,cancelOrderHandler,requestReturnHandler};
