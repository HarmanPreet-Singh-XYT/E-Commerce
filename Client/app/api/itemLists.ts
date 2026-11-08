"use server"
import { userClient } from '../../Helpers/backendClient';

interface cart{
    cartItemID:number,
    userID:number,
    productID:number,
    productPrice:number,
    colorID:number,
    sizeID:number,
    quantity: number,
}
interface wishlist{
    wishlistItemID:number,
    userID:number,
    productID:number,
}

async function cartAddHandler({cartItemID,userID,productID,productPrice,colorID,sizeID,quantity}:cart) {
  try {
    const response = await (await userClient()).post(`/api/user/insert/cartitem`, {cartItemID,userID,productID,productPrice,colorID,sizeID,quantity});
    return {status:response.status,message:'Successful'}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};

async function wishlistAddHandler({wishlistItemID,userID,productID}:wishlist) {
    try {
      const response = await (await userClient()).post(`/api/user/insert/wishlistitem`, {wishlistItemID,userID,productID});
      return {status:response.status,message:'Successful'}
    } catch (error: any) {
      if (error.response) {
        return { status: error.response.status, data: error.response.data };
      }
      return { status: 500, error: 'Internal Server Error' };
    }
};
async function wishlistDeleteHandler({wishlistItemID,userID}:{wishlistItemID:number,userID:number}) {
    try {
      const response = await (await userClient()).delete(`/api/user/delete/wishlistitem`, {
        data:{wishlistItemID,userID}
      });
      return {status:response.status,message:'Successful'}
    } catch (error: any) {
      if (error.response) {
        return { status: error.response.status, data: error.response.data };
      }
      return { status: 500, error: 'Internal Server Error' };
    }
};
async function cartDeleteHandler({userID,cartItemID}:{userID:number,cartItemID:number}) {
    try {
      const response = await (await userClient()).delete(`/api/user/delete/cartitem`, {
        data:{userID,cartItemID}
      });
      return {status:response.status,message:'Successful'}
    } catch (error: any) {
      if (error.response) {
        return { status: error.response.status, data: error.response.data };
      }
      return { status: 500, error: 'Internal Server Error' };
    }
};
async function mergeCartHandler(items:{productID:number,colorID:number,sizeID:number,quantity:number}[]) {
  try {
    const response = await (await userClient()).post(`/api/user/cart/merge`, { items });
    return {status:response.status,data:response.data};
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, error: 'Internal Server Error' };
  }
}
async function moveWishlistToCartHandler(wishlistItemID:number) {
  try {
    const response = await (await userClient()).post(`/api/user/wishlist/move-to-cart`, { wishlistItemID });
    return {status:response.status,data:response.data};
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, data: { error: 'Internal Server Error' } };
  }
}
export {moveWishlistToCartHandler,cartAddHandler,wishlistAddHandler,wishlistDeleteHandler,cartDeleteHandler,mergeCartHandler}
