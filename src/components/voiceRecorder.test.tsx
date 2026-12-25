// N-23, N-30 (UX audit): before anything is recorded, the recorder shows no empty waveform, says whether the length
// is the least or the most, labels the red button, and puts who will hear it right above the controls.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VoiceRecorder } from './VoiceRecorder';

vi.mock('../lib/opus/encoder', async (original) => ({ ...await original<object>(), canEncodeOpus: () => true }));

describe('VoiceRecorder before recording', () => {
  it('a 5-minute missed-day note: at least 5:00, labelled, an empty waveform, the audience above the button', () => {
    const { container } = render(<VoiceRecorder targetSeconds={300} minSeconds={300} onSend={vi.fn()} audience="Everyone in WMT can hear this." />);
    expect(screen.getByText('At least 5:00')).toBeTruthy();
    expect(screen.queryByText(/^of /)).toBeNull();
    expect(screen.getByText('Tap to record')).toBeTruthy();
    // The waveform's room is kept, so Record doesn't push Stop down, but nothing is drawn in it yet.
    expect(container.querySelector('[class*="wave"]')?.children.length).toBe(0);
    const audience = screen.getByText('Everyone in WMT can hear this.');
    const button = screen.getByRole('button', { name: 'Start recording' });
    expect(audience.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a short note with a limit: up to its most', () => {
    render(<VoiceRecorder targetSeconds={60} minSeconds={1} maxSeconds={60} onSend={vi.fn()} />);
    expect(screen.getByText('Up to 1:00')).toBeTruthy();
  });
});
