import { useApp } from "@/Helpers/AccountDialog"; // Adjust the import path as necessary
import { useRouter } from 'next/navigation';
import { useAppDispatch } from "../app/hooks";
import { setDefaultAccount } from "@/features/UIUpdates/UserAccount";
import signInHandler, { demoSignInHandler } from '@/app/api/signin';
import signUpHandler from '@/app/api/signup';
import sessionHandler from "@/app/api/sessionauth";
import authDataHandler from "@/app/api/googleAuth";
import { safeNext } from "@/components/Account/ReturnToCheckout";
/** Where to go after signing in: the page that sent the visitor here (?next=), if it is a path on this site. */
const afterLoginPath = (): string => {
  try {
    const raw = new URLSearchParams(window.location.search).get('next');
    return safeNext(raw) ?? '/';
  } catch { return '/'; }
};
const useAuth = () => {
  const { toggleLoggedIn, toggleIsIncorrect, toggleIsExists, toggleServerError, setLoggedIn, showMessage } = useApp();
  const router = useRouter();
  const dispatch = useAppDispatch();

  const checkLogin = async (form: { email: string; password: string; code?: string }, remember: boolean,setloading:React.Dispatch<React.SetStateAction<boolean>>, onTwoFactor?: (wrongCode: boolean) => void, onIncorrect?: () => void) => {
    try {
      // const res = await axios.post('/api/signin', { email: form.email, password: form.password, remember });
      const res = await signInHandler({email:form.email,password:form.password,remember,code:form.code})
      switch (res.status) {
        case 202:
          // The password was right; ask for the authenticator (or recovery) code.
          setloading(false);
          onTwoFactor?.(false);
          break;
        case 200:
          try {
            const data = {
              userID: res.data.userData.userID,
              userName: res.data.userData.userName,
              email: res.data.userData.email,
              mobile_number: res.data.userData.mobile_number,
              dob: res.data.userData.dob,
            };
            dispatch(setDefaultAccount(data));
            setloading(false);
            setLoggedIn(true);
            router.push(afterLoginPath());
          } catch (tokenError) {
            setloading(false);
            toggleServerError(); // Optionally, handle token verification errors differently
          }
          break;
        case 401:
        case 404:
        case 205:
          setloading(false);
          if ((res.data as any)?.code === 'TWO_FACTOR_INVALID') { onTwoFactor?.(true); break; }
          if (onIncorrect) onIncorrect(); else toggleIsIncorrect();
          break;
        case 429:
          setloading(false);
          showMessage('Too many attempts. Please wait a few minutes and try again.');
          break;
        case 400:
          setloading(false);
          showMessage('Please check your email and password (the password is 8 to 32 characters).');
          break;
        default:
          setloading(false);
          toggleServerError();
          break;
      }
    } catch (err) {
      setloading(false);
      toggleServerError();
    }
  };

  const registerUser = async (
    form: {
      userName: string;
      email: string;
      password: string;
      mobile_number: number;
      dob: string;
      form_token?: string;
      hp_extra?: string;
    },
    promotional: boolean,
    setloading:React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    try {
      const res = await signUpHandler(form,promotional);
      switch (res.status) {
        case 200:
          setloading(false);
          // The answer is the same whether or not the address was already registered, and there is no session yet:
          // the customer confirms their email, then signs in.
          router.push(`/welcome?email=${encodeURIComponent(form.email)}`);
          break;
        case 409:
        case 205:
          setloading(false);
          toggleIsExists();
          break;
        case 429:
          setloading(false);
          showMessage('Too many attempts. Please wait a few minutes and try again.');
          break;
        case 400: {
          setloading(false);
          const fields: string[] = res.data?.fields ?? [];
          const names: Record<string, string> = { userName: 'name', email: 'email', password: 'password (8 to 32 characters)', mobile_number: 'mobile number', dob: 'date of birth' };
          const bad = fields.map(f => names[f]).filter(Boolean);
          showMessage(bad.length ? `Please check your ${bad.join(', ')}.` : 'Please check the details you entered.');
          break;
        }
        default:
          setloading(false);
          toggleServerError();
          break;
      }
    } catch (err) {
      setloading(false);
      toggleServerError();
    }
  };
  const checkSession = async () => {
      try {
        const res = await sessionHandler();
        switch (res.status) {
          case 200:
            try {
              const data = {
                userID: res.data.userData.userID,
                userName: res.data.userData.userName,
                email: res.data.userData.email,
                mobile_number: res.data.userData.mobile_number,
                dob: res.data.userData.dob,
              };
              dispatch(setDefaultAccount(data));
              setLoggedIn(true);
              return {success:true,data};
            } catch (tokenError) {
              // console.log('Login Failed')
              return {success:false};
            }
          case 500:
            // console.log('Server Error');
            return {success:false};
        }
      } catch (err) {
        return {success:false};
        // console.log("Login Failed");
      }
  };
  const checkAuthLogin = async (authCode:string,setloading:React.Dispatch<React.SetStateAction<boolean>>)=>{
    try {
      const res = await authDataHandler(authCode);
      switch (res.status) {
        case 200:
          try {
            const data = {
              userID: res.data.userData.userID,
              userName: res.data.userData.userName,
              email: res.data.userData.email,
              mobile_number: res.data.userData.mobile_number,
              dob: res.data.userData.dob,
            };
            dispatch(setDefaultAccount(data));
            setloading(false);
            setLoggedIn(true);
            router.push(afterLoginPath());
          } catch (tokenError) {
            setloading(false);
            toggleServerError(); // Optionally, handle token verification errors differently
          }
          break;
        case 404:
          setloading(false);
          if (res.data?.signupToken) {
            // First time with Google: collect the phone number and birthday, then the account is created.
            try { sessionStorage.setItem('googleSignup', JSON.stringify({ token: res.data.signupToken, email: res.data.email, name: res.data.name })); } catch {}
            router.push('/sign-up/google');
          } else showMessage('No account uses this Google email.');
          break;
        case 429:
          setloading(false);
          showMessage('Too many attempts. Please wait a few minutes and try again.');
          break;
        case 401:
        case 205:
          setloading(false);
          toggleIsIncorrect();
          break;
        default:
          setloading(false);
          toggleServerError();
          break;
      }
    } catch (error) {
      setloading(false);
      toggleServerError();
    }
    }
  const checkDemoLogin = async (setloading: React.Dispatch<React.SetStateAction<boolean>>) => {
    try {
      const res = await demoSignInHandler();
      setloading(false);
      if (res.status === 429) return showMessage('Too many attempts. Please wait a few minutes and try again.');
      if (res.status !== 200) return toggleServerError();
      const { userID, userName, email, mobile_number, dob } = res.data.userData;
      dispatch(setDefaultAccount({ userID, userName, email, mobile_number, dob }));
      setLoggedIn(true);
      router.push('/admin');
    } catch {
      setloading(false);
      toggleServerError();
    }
  };
  return { checkLogin, registerUser, checkSession, checkAuthLogin, checkDemoLogin };
};

export default useAuth;
