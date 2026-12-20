import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { login } from './actions';
import { Section } from './ui';

export function LoginForm({ configured, error }: { configured: boolean; error: boolean }) {
  if (!configured) {
    return (
      <Section title="Admin is locked">
        <p className="text-sm text-muted-foreground">
          Add an <code>ADMIN_PASSWORD</code> environment variable in Vercel (Settings, Environment Variables),
          redeploy, then come back here to sign in.
        </p>
      </Section>
    );
  }
  return (
    <Section title="Sign in">
      <form action={login} className="flex max-w-sm gap-2">
        <Input type="password" name="password" placeholder="Admin password" autoFocus required />
        <Button type="submit">Sign in</Button>
      </form>
      {error && <p className="mt-2 text-sm text-destructive">That password didn&apos;t match.</p>}
    </Section>
  );
}
