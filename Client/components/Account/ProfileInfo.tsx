import { ChevronRightIcon } from '@heroicons/react/24/outline';
import React from 'react'
interface Account{
    userID:number;
    userName:string;
    email:string;
    mobile_number:number;
    dob:string;
  }
const ProfileInfo = ({Component,setdialogType}:{Component:Account,setdialogType:React.Dispatch<React.SetStateAction<string | null>>}) => {
    return (
        <div className="p-4 sm:p-6 w-full max-w-[600px]">
            <div className='flex justify-between border-b items-center'>
            <h1 className="text-xl font-semibold mb-4 pb-2">Basic info</h1>
            <button className='text-sm text-white px-2 py-2 rounded-xl font-medium hover:bg-primary-800 bg-primary-600' onClick={()=>setdialogType('password')}>Change Password</button>
            </div>
            <div className='w-full mb-10'>
                <div className='flex items-center gap-3 border-b py-4'>
                    <p className='w-1/3 shrink-0'>Name</p>
                    <p className='flex-1 min-w-0 break-words'>{Component.userName}</p>
                    <button type='button' aria-label='Edit name' onClick={()=>setdialogType('name')} className='shrink-0'><ChevronRightIcon width={20}/></button>
                </div>
                <div className='flex items-center gap-3 border-b py-4'>
                    <p className='w-1/3 shrink-0'>Date of Birth</p>
                    <p className='flex-1 min-w-0 break-words'>{Component.dob}</p>
                    <button type='button' aria-label='Edit date of birth' onClick={()=>setdialogType('date of birth')} className='shrink-0'><ChevronRightIcon width={20}/></button>
                </div>
                {/* <div className='flex border-b py-4 justify-between relative'>
                    <p>Gender</p>
                    <p className='absolute left-[40%]'>{dummydata1.gender}</p>
                    <ChevronRightIcon width={20} className='cursor-pointer'/>
                </div> */}
            </div>
            <h1 className='text-xl font-semibold mt-2 mb-2 border-b pb-2'>Account Info</h1>
            <div>
                <div className='flex items-center gap-3 border-b py-4'>
                    <p className='w-1/3 shrink-0'>Email</p>
                    <p className='flex-1 min-w-0 break-words'>{Component.email}</p>
                    <button type='button' aria-label='Edit email' onClick={()=>setdialogType('email')} className='shrink-0'><ChevronRightIcon width={20}/></button>
                </div>
                <div className='flex items-center gap-3 border-b py-4'>
                    <p className='w-1/3 shrink-0'>Mobile Number</p>
                    <p className='flex-1 min-w-0 break-words'>{Component.mobile_number}</p>
                    <button type='button' aria-label='Edit mobile number' onClick={()=>setdialogType('number')} className='shrink-0'><ChevronRightIcon width={20}/></button>
                </div>
            </div>
        </div>
      );
};

export default ProfileInfo