"use client"
import Common from '@/components/CommonPage/Common'
import GroupProducts from '@/components/Catalog/GroupProducts'

const Inner = () => <GroupProducts kind="collection" />

export default function Page() {
  return <Common Component={Inner}/>
}
