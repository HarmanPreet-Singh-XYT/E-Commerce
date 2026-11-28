"use client"
import React from 'react'
import Navbar from '@/components/Navbar'
import Trends from '@/components/Trends'
import Status from '@/components/Status'
import Footer from '@/components/Footer'
import Details from '@/components/Details'
import Tabs from '@/components/Tabs'
import Menubar from '@/components/Mobile-Interface/Menubar'
import { Provider } from 'react-redux'
import Cart from '@/components/ProductUi/Cart'
import Favourite from '@/components/ProductUi/Favourite'
import { MenuProvider } from '@/Helpers/MenuContext'
import Banner from '@/components/Banner'
import { AppProvider } from '@/Helpers/AccountDialog'
import { store } from './store'
import Session from '@/components/Session'
import { STORE_NAME } from '@/Helpers/store'
import VerifyBanner from '@/components/VerifyBanner'
import AnnouncementBar from '@/components/AnnouncementBar'
import CampaignStrip from '@/components/CampaignStrip'
import { CompareBar, CompareProvider } from '@/components/Compare/CompareContext'
import { ToastProvider } from '@/components/Toast'

/**
 * The shop's home page.
 *
 * The providers live here rather than in the root layout: the layout is a Server Component,
 * and moving them out made the admin and seller layouts render twice.
 *
 * `<main>` deliberately does not wrap the navigation or footer. A skip link that lands inside
 * a `<main>` containing the navbar would skip nothing, so the nav sits outside it and the
 * skip link points at `#main-content`.
 */
const App = () => {

  return (
    <Provider store={store}>
      <MenuProvider>
        <AppProvider>
          <ToastProvider>
          <div className='overflow-x-hidden w-full min-h-screen flex flex-col items-center'>
            <Session/>
            <Cart/>
            <Favourite/>
            <Menubar/>
            <VerifyBanner/>
            <CompareProvider>
              <CampaignStrip/>
              <header className='w-full'>
                <AnnouncementBar/>
                <Navbar/>
              </header>
              <main id='main-content' className='min-h-screen w-full flex items-center flex-col overflow-x-hidden'>
                <h1 className='sr-only'>{STORE_NAME}: shop new arrivals, best sellers and deals</h1>
                <Banner/>
                <Trends/>
                <Status/>
                <Details/>
                <Tabs/>
              </main>
              <CompareBar/>
            </CompareProvider>
            <Footer/>
          </div>
          </ToastProvider>
        </AppProvider>
      </MenuProvider>
    </Provider>
  )
}

export default App
