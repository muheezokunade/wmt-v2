import { afterEach, describe, expect, it, vi } from 'vitest';
import { joinGroupLink, normalizeWhatsapp, registerSeason } from '../../lib/seasonJoin';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Join WMT', () => {
  it('normalizes local and international phone numbers', () => {
    expect(normalizeWhatsapp('0801 234 5678')).toBe('+2348012345678');
    expect(normalizeWhatsapp('+44 (7700) 900123')).toBe('+447700900123');
    expect(normalizeWhatsapp('01110000000')).toBeNull();
    expect(normalizeWhatsapp('0801 234 567')).toBeNull();
  });
  it('reads a Nigerian number however it was typed, without the 0 after +234', () => {
    for (const typed of ['+234 0803 123 4567', '+234 803 123 4567', '2348031234567', '234 0803 123 4567', '00234 803 123 4567', '(0803) 123-4567']) {
      expect(normalizeWhatsapp(typed), typed).toBe('+2348031234567');
    }
    expect(normalizeWhatsapp('+234 803 123 456')).toBeNull();
    expect(normalizeWhatsapp('0044 7700 900123')).toBe('+447700900123');
  });
  it('uses only a validated HTTPS WhatsApp group link', () => {
    expect(joinGroupLink('https://chat.whatsapp.com/ExampleGroup')).toBe(
      'https://chat.whatsapp.com/ExampleGroup',
    );
    expect(
      joinGroupLink('https://chat.whatsapp.com.example.test/ExampleGroup'),
    ).toBeNull();
    expect(joinGroupLink('http://chat.whatsapp.com/ExampleGroup')).toBeNull();
  });
});

it('submits to the registration Worker and recognizes a rate-limit response', async () => {
  vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
  const send = vi.fn(async () => new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', send);
  const details = {
    season: '2027', name: 'Example', email: 'example@example.test', phone: '+2348012345678', focus: ['Study'],
  };
  await expect(registerSeason(details)).rejects.toThrow('registration_rate_limited');
  expect(send).toHaveBeenCalledWith('https://registration.example.test/v1/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(details),
  });
});
