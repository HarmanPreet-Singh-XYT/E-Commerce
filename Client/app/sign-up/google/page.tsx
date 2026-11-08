"use client"
import GoogleSignup from '@/components/Login/GoogleSignup'
import { AppProvider } from '@/Helpers/AccountDialog'
import React from 'react'
import { store } from '@/app/store'
import { Provider } from 'react-redux'

export default function Page() {
  return (
    <AppProvider>
      <Provider store={store}>
        <GoogleSignup/>
      </Provider>
    </AppProvider>
  )
}
