import { Suspense } from 'react';
import LoginForm from './LoginForm';

export const metadata = { title: 'Connexion' };

export default function LoginPage() {
  return (
    <div className="auth-page">
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
