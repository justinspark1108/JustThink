'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Share2, Check } from 'lucide-react';
import { shareText, type DailyResult } from '@/lib/daily-client';

interface ShareCardProps {
  number: number;
  theme: string;
  result: DailyResult;
  streak: number;
}

/** Shows the daily result and lets the player share it (share sheet or clipboard). */
export function ShareCard({ number, theme, result, streak }: ShareCardProps) {
  const [copied, setCopied] = useState(false);
  const url = typeof window !== 'undefined' ? window.location.origin : '';
  const text = shareText({ number, theme, result, streak, url });

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
    } catch {
      // Share sheet dismissed or unavailable: fall back to the clipboard.
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked; the text is still visible to copy by hand.
    }
  };

  return (
    <Card className="border-primary/30">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium text-muted-foreground">Share your result</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <pre className="whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-sm font-sans">{text}</pre>
        <Button onClick={share} className="w-full sm:w-auto gap-2">
          {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
          {copied ? 'Copied!' : 'Share'}
        </Button>
      </CardContent>
    </Card>
  );
}
