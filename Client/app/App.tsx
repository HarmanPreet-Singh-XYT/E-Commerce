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
const App = () => {

  return (
    <Provider store={store}>
      <MenuProvider>
        <AppProvider>
          <Session/>
          <main className='min-h-screen w-full flex items-center flex-col overflow-x-hidden'>
              <h1 className='sr-only'>{STORE_NAME}: shop new arrivals, best sellers and deals</h1>
              <Cart/>
              <Favourite/>
              <Menubar/>
              <VerifyBanner/>
              <CompareProvider>
                <CampaignStrip/>
                <AnnouncementBar/>
                <Navbar/>
                <Banner/>
                <Trends/>
                <Status/>
                <Details/>
                <Tabs/>
                <CompareBar/>
              </CompareProvider>
              <Footer/>
          </main>
        </AppProvider>
      </MenuProvider>
    </Provider>
  )
}

export default App