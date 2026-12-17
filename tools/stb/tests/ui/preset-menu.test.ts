import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mountPresetMenu } from '@/ui/preset-menu';

describe('Reset all edits', () => {
  const onResetAll = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    onResetAll.mockClear();
    document.body.innerHTML = '<div id="host"></div>';
    mountPresetMenu(document.getElementById('host')!, { onResetAll });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  function click(answer: boolean) {
    const confirm = vi.fn(() => answer);
    vi.stubGlobal('confirm', confirm);
    document.querySelector<HTMLButtonElement>('#stb-reset-all')!.click();
    return confirm;
  }

  it('resets after the confirmation', () => {
    expect(click(true)).toHaveBeenCalledOnce();
    expect(onResetAll).toHaveBeenCalledOnce();
  });

  it('does nothing when the confirmation is cancelled', () => {
    expect(click(false)).toHaveBeenCalledOnce();
    expect(onResetAll).not.toHaveBeenCalled();
  });
});
