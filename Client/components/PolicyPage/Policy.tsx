import React,{useState} from 'react'
import PrivacyPolicy from './PrivacyPolicy';
import RefundCancellation from './RefundCancellation';
import TermsConditions from './TermsConditions';

const Policy = () => {
  const policyTypes = [
    "Privacy Policy","Terms & Conditions","Refund & Concellation"
  ]
  const [policyType, setPolicyType] = useState(policyTypes[1]);
  return (
    <div className='flex flex-col justify-center border-t py-5'>
      <div className='flex gap-10 justify-center pb-5'>
      {policyTypes.map((each,index)=>
        <button className={`py-2.5 px-5 rounded-lg text-sm font-medium transition-colors ${policyType === each ? 'bg-primary-600 text-white' : 'border border-gray-300 bg-white text-gray-900 hover:bg-gray-100'}`} onClick={()=>setPolicyType(each)} key={index}>{each}</button>
      )}
      </div>
      <div>
        {policyType===policyTypes[0] && <PrivacyPolicy/>}
        {policyType===policyTypes[1] && <TermsConditions/>}
        {policyType===policyTypes[2] && <RefundCancellation/>}
      </div>
    </div>
  )
}

export default Policy;