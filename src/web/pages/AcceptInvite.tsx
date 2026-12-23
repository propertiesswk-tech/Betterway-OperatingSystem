import React from 'react';
import { Link } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { ActionButton } from '../ui/kit';

/** Opened from older invitation links. Accounts now start with a temporary password from an Owner. */
export function AcceptInvite() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bwos-bg,#F1EFE9)] p-4">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-6 sm:p-8 shadow-md space-y-5">
        <BwLogo variant="master" style={{ height: 28 }} />
        <div>
          <h1 className="text-xl font-bold">Start using Betterway OS</h1>
          <p className="text-sm text-[var(--bwos-muted,#5E6B7B)] mt-1">
            Sign in with your work email and the temporary password an Owner gave you. You will choose your own password on
            the next screen.
          </p>
        </div>
        <Link to="/login" className="block">
          <ActionButton variant="primary" className="w-full" icon={<LogIn className="w-4 h-4" />}>
            Go to sign in
          </ActionButton>
        </Link>
      </div>
    </div>
  );
}
