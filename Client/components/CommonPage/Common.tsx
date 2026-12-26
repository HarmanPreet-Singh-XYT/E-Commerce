"use client"
import Footer from '@/components/Footer'
import Menubar from '@/components/Mobile-Interface/Menubar'
import Navbar from '@/components/Navbar'
import { ToastProvider } from '@/components/Toast'
import { MenuProvider } from '@/Helpers/MenuContext'
import React from 'react'
import Cart from '../ProductUi/Cart'
import Favourite from '../ProductUi/Favourite'
import { AppProvider } from '@/Helpers/AccountDialog'
import { Provider } from 'react-redux'
import { store } from '@/app/store'
import Session from '../Session'
import VerifyBanner from '../VerifyBanner'
import AnnouncementBar from '../AnnouncementBar'
import { CompareBar, CompareProvider } from '../Compare/CompareContext'
import { CurrencyBoundary, CurrencyInit } from '../CurrencyProvider'
interface ParentComponentProps {
  Component?: React.ComponentType;
  children?: React.ReactNode;
}
const Common: React.FC<ParentComponentProps> = ({Component, children}) => {
  return (
    <Provider store={store}>
      <div className='overflow-x-hidden w-full min-h-screen flex flex-col items-center'>
        <MenuProvider>
          <AppProvider>
            <Session/>
            <CurrencyInit/>
            <Menubar/>
            <CurrencyBoundary><Cart/><Favourite/></CurrencyBoundary>
            <VerifyBanner/>
            <CompareProvider>
              <ToastProvider>
                <header className='w-full'>
                  <AnnouncementBar/>
                  <Navbar/>
                </header>
                {/* The nav stays outside <main> so the skip link actually skips it. */}
                <main id='main-content' className='w-full flex-1 flex flex-col items-center'>
                  <CurrencyBoundary>{Component ? <Component/> : children}</CurrencyBoundary>
                </main>
              </ToastProvider>
              <CompareBar/>
            </CompareProvider>
            <Footer/>
          </AppProvider>
        </MenuProvider>
      </div>
    </Provider>
  )
}

export default Common