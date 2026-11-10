import { COMPANY_ADDRESS, SUPPORT_EMAIL, SUPPORT_PHONE } from '@/Helpers/store';
import contactHandler from '@/app/api/contact';
import React, { useState } from 'react'
import BotTrap from '../BotTrap';

const ContactForm = () => {
    const [loading, setloading] = useState(false);
    const [message, setmessage] = useState<null | string>(null);
    const [sent, setSent] = useState(false);
    async function formSubmit(e:any){
        e.preventDefault();
        setmessage(null);
        setloading(true);
        const data = {
            name:e.target.name.value,
            email:e.target.email.value,
            phone:e.target.phone.value,
            method:e.target.radiogroup.value,
            message:e.target.message.value,
            form_token:e.target.form_token.value,
            hp_extra:e.target.hp_extra.value
        }
        const form = e.target as HTMLFormElement;
        const response = await contactHandler(data);
        switch (response.status) {
            case 200:
                setSent(true);
                setmessage(`Thank you! Your message was received (reference #${response.data.id}). We will get back to you as soon as we can.`)
                form.reset();
                setloading(false);
                break;
            case 400:
                setSent(false);
                setmessage((response as any).data?.error ?? 'Please check the details you entered.');
                setloading(false);
                break;
            case 429:
                setSent(false);
                setmessage('You have sent several messages recently. Please wait a while before sending another.');
                setloading(false);
                break;
            default:
                setSent(false);
                setmessage('We faced an error while processing your request. Please try again later.')
                setloading(false);
                break;
        }
    }
  return (
    <section className="py-24">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div className="grid lg:grid-cols-2 grid-cols-1">
          <div className="lg:mb-0 mb-10">
              <div className="group w-full h-full">
                  <div className="relative h-full">
                      <img src="/assets/1696488602.png" alt="ContactUs tailwind section" className="w-full h-full lg:rounded-l-2xl rounded-2xl bg-blend-multiply bg-primary-700"/>
                      <h1 className="font-manrope text-white text-4xl font-bold leading-10 absolute top-11 left-11">Contact us</h1>
                      <div className="absolute bottom-0 w-full lg:p-11 p-5">
                          <div className="bg-white rounded-lg p-6 block">
                              {SUPPORT_PHONE && <a href={`tel:${SUPPORT_PHONE}`} className="flex items-center mb-6">
                                  <svg width="30" height="30" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
                                      <path d="M22.3092 18.3098C22.0157 18.198 21.8689 18.1421 21.7145 18.1287C21.56 18.1154 21.4058 18.1453 21.0975 18.205L17.8126 18.8416C17.4392 18.9139 17.2525 18.9501 17.0616 18.9206C16.8707 18.891 16.7141 18.8058 16.4008 18.6353C13.8644 17.2551 12.1853 15.6617 11.1192 13.3695C10.9964 13.1055 10.935 12.9735 10.9133 12.8017C10.8917 12.6298 10.9218 12.4684 10.982 12.1456L11.6196 8.72559C11.6759 8.42342 11.7041 8.27233 11.6908 8.12115C11.6775 7.96998 11.6234 7.82612 11.5153 7.5384L10.6314 5.18758C10.37 4.49217 10.2392 4.14447 9.95437 3.94723C9.6695 3.75 9.29804 3.75 8.5551 3.75H5.85778C4.58478 3.75 3.58264 4.8018 3.77336 6.06012C4.24735 9.20085 5.64674 14.8966 9.73544 18.9853C14.0295 23.2794 20.2151 25.1426 23.6187 25.884C24.9335 26.1696 26.0993 25.1448 26.0993 23.7985V21.2824C26.0993 20.5428 26.0993 20.173 25.9034 19.8888C25.7076 19.6046 25.362 19.4729 24.6708 19.2096L22.3092 18.3098Z" stroke="#4F46E5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                  </svg>
                                  <h5 className="text-black text-base font-normal leading-6 ml-5">{SUPPORT_PHONE}</h5>
                              </a>}
                              {SUPPORT_EMAIL && <a href={`mailto:${SUPPORT_EMAIL}`} className="flex items-center mb-6">
                                  <svg width="30" height="30" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
                                      <path d="M2.81501 8.75L10.1985 13.6191C12.8358 15.2015 14.1544 15.9927 15.6032 15.9582C17.0519 15.9237 18.3315 15.0707 20.8905 13.3647L27.185 8.75M12.5 25H17.5C22.214 25 24.5711 25 26.0355 23.5355C27.5 22.0711 27.5 19.714 27.5 15C27.5 10.286 27.5 7.92893 26.0355 6.46447C24.5711 5 22.214 5 17.5 5H12.5C7.78595 5 5.42893 5 3.96447 6.46447C2.5 7.92893 2.5 10.286 2.5 15C2.5 19.714 2.5 22.0711 3.96447 23.5355C5.42893 25 7.78595 25 12.5 25Z" stroke="#4F46E5" strokeWidth="2" strokeLinecap="round"/>
                                  </svg>
                                  <h5 className="text-black text-base font-normal leading-6 ml-5">{SUPPORT_EMAIL}</h5>
                              </a>}
                              {COMPANY_ADDRESS && <div className="flex items-center">
                                  <svg width="30" height="30" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
                                      <path d="M25 12.9169C25 17.716 21.1939 21.5832 18.2779 24.9828C16.8385 26.6609 16.1188 27.5 15 27.5C13.8812 27.5 13.1615 26.6609 11.7221 24.9828C8.80612 21.5832 5 17.716 5 12.9169C5 10.1542 6.05357 7.5046 7.92893 5.55105C9.8043 3.59749 12.3478 2.5 15 2.5C17.6522 2.5 20.1957 3.59749 22.0711 5.55105C23.9464 7.5046 25 10.1542 25 12.9169Z" stroke="#4F46E5" strokeWidth="2"/>
                                      <path d="M17.5 11.6148C17.5 13.0531 16.3807 14.219 15 14.219C13.6193 14.219 12.5 13.0531 12.5 11.6148C12.5 10.1765 13.6193 9.01058 15 9.01058C16.3807 9.01058 17.5 10.1765 17.5 11.6148Z" stroke="#4F46E5" strokeWidth="2"/>
                                  </svg>
                                  <h5 className="text-black text-base font-normal leading-6 ml-5">{COMPANY_ADDRESS.split('|').map(l => l.trim()).join(', ')}</h5>
                              </div>}
                          </div>
                      </div>
                  </div>
              </div>
          </div>

          <form action={'/'} onSubmit={formSubmit} className="bg-gray-50 p-5 lg:p-11 lg:rounded-r-2xl rounded-2xl relative">
            <BotTrap />
              <h2 className="text-primary-700 font-manrope text-4xl font-semibold leading-10 mb-11">Send Us A Message</h2>
              <input required type="text" name='name' id='name' aria-label='Your name' autoComplete='name' minLength={2} maxLength={64} className="w-full h-12 text-gray-600 placeholder-gray-400  shadow-xs bg-transparent text-lg font-normal leading-7 rounded-full border border-gray-200 focus:outline-hidden pl-4 mb-10" placeholder="Name"/>
              <input required type="email" name='email' id='email' aria-label='Your email' autoComplete='email' maxLength={128} className="w-full h-12 text-gray-600 placeholder-gray-400 shadow-xs bg-transparent text-lg font-normal leading-7 rounded-full border border-gray-200 focus:outline-hidden pl-4 mb-10" placeholder="Email"/>
              <input required type="tel" name='phone' id='phone' aria-label='Your phone number' autoComplete='tel' inputMode='tel' pattern='\+?[0-9][0-9 ()\-]{5,18}[0-9]' title='7-15 digits, an optional leading +' maxLength={20} className="w-full h-12 text-gray-600 placeholder-gray-400 shadow-xs bg-transparent text-lg font-normal leading-7 rounded-full border border-gray-200 focus:outline-hidden pl-4 mb-10" placeholder="Phone"/>
              <div className="mb-10">
                  <h4 className="text-gray-500 text-lg font-normal leading-7 mb-4">Preferred method  of communication</h4>
                  <div className="flex">
                      <div className="flex items-center mr-11 gap-2">
                          <input defaultChecked value={'email'} id="contact-by-email" aria-label='Contact me by email' type="radio" name="radiogroup" className="checked:bg-no-repeat checked:bg-center checked:border-primary-500 checked:bg-primary-100"/>
                          <label className="flex items-center cursor-pointer text-gray-500 text-base font-normal leading-6">
                            Email 
                          </label>
                      </div>
                      <div className="flex items-center gap-2">
                          <input value={'phone'} id="contact-by-phone" aria-label='Contact me by phone' type="radio" name="radiogroup" className="checked:bg-no-repeat checked:bg-center checked:border-primary-500 checked:bg-primary-100"/>
                          <label  className="flex items-center cursor-pointer text-gray-500 text-base font-normal leading-6">
                            Phone 
                          </label>
                      </div>
                  </div>
              </div>
              <textarea required name='message' id='message' aria-label='Your message' maxLength={2000} className="w-full h-32 text-gray-600 placeholder-gray-400 bg-transparent text-lg shadow-xs font-normal leading-7 rounded-lg border border-gray-200 focus:outline-hidden pl-4 mb-10" placeholder="Message"></textarea>
              <button type='submit' disabled={loading} className="w-full h-12 text-white text-base font-semibold leading-6 rounded-lg transition-colors duration-150 hover:bg-primary-800 bg-primary-600 shadow-xs">
              {loading ? <div className="relative"><div className=''>
                <div className='shadow-sm rounded-xl w-[120px] mx-auto'>
                    <div className="border-gray-300 my-auto mx-auto h-8 w-8 animate-spin rounded-full border-8 border-t-primary-600" />
                </div>
                
            </div></div> : "Send"}
              </button>
              {message!=null && <p role={sent ? 'status' : 'alert'} className={`text-xl font-medium ${sent ? 'text-green-700' : 'text-red-600'}`}>{message}</p>}
        </form>
    </div>
    </div>
  </section>
                                          
  )
}

export default ContactForm