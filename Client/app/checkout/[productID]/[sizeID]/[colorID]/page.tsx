'use client'
import CurrencyProvider from '@/components/CurrencyProvider'
import Checkout from '@/components/Checkout/Checkout'
import { MenuProvider } from '@/Helpers/MenuContext'
import React from 'react'
import { AppProvider } from '@/Helpers/AccountDialog'
import { Provider } from 'react-redux'
import { store } from '@/app/store'
const page = () => {
    return (
        <Provider store={store}>
                <MenuProvider>
                    <AppProvider>
                        <CurrencyProvider><Checkout/></CurrencyProvider>
                    </AppProvider>
                </MenuProvider>
        </Provider>
    )
}

export default page