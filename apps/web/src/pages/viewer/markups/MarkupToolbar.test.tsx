import { DEFAULT_MARKUP_STYLE } from '@cde/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../test/render.js';
import { MarkupToolbar } from './MarkupToolbar.js';

describe('işaretleme araç çubuğu', () => {
  it('etkin araç ve renk basılı; renk dolguyu da izler; damga yalnızca verilince', async () => {
    const onTool = vi.fn();
    const onStyle = vi.fn();
    const style = { ...DEFAULT_MARKUP_STYLE, stroke: '#e03131', fill: '#e03131' };
    renderWithProviders(
      <MarkupToolbar tool="cloud" onTool={onTool} style={style} onStyle={onStyle} />,
    );
    const bar = screen.getByRole('toolbar', { name: 'Markup tools' });
    expect(bar).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cloud' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Colour: Red' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByRole('button', { name: 'Stamp' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Rectangle' }));
    expect(onTool).toHaveBeenCalledWith('rect');
    await userEvent.click(screen.getByRole('button', { name: 'Colour: Blue' }));
    expect(onStyle).toHaveBeenLastCalledWith({ ...style, stroke: '#1971c2', fill: '#1971c2' });
    await userEvent.click(screen.getByRole('switch', { name: 'Fill' }));
    expect(onStyle).toHaveBeenLastCalledWith({ ...style, fill: null });
  });
});
