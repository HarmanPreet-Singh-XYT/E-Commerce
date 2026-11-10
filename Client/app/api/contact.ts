"use server"
import backendClient from '../../Helpers/backendClient';

export default async function contactHandler({name,email,phone,method,message,form_token,hp_extra}:{name:string,email:string,phone:string,method:string,message:string,form_token?:string,hp_extra?:string}) {
  try {
    const response = await backendClient.post(`/api/contact`,{name,email,phone,method,message,form_token,hp_extra});
    return {status:response.status,data:response.data}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
