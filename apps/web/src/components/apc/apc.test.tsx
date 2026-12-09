import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BulkBar } from './BulkBar.js';
import { Inspector } from './Inspector.js';
import { Segmented } from './Segmented.js';
import { ViewerDock } from './Viewer.js';

describe('Inspector', () => {
  it('Escape ve Close düğmesi kapatır', async () => {
    const onClose = vi.fn();
    render(
      <Inspector label="File: a.pdf" title="a.pdf" onClose={onClose}>
        gövde
      </Inspector>,
    );
    expect(screen.getByRole('region', { name: 'File: a.pdf' })).toHaveTextContent('gövde');
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('odak bir alandayken ya da diyalog açıkken Escape kapatmaz', async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Inspector label="File" title="a.pdf" onClose={onClose}>
        <input aria-label="Filter" />
      </Inspector>,
    );
    await userEvent.click(screen.getByLabelText('Filter'));
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <Inspector label="File" title="a.pdf" onClose={onClose}>
        <div role="dialog" aria-label="Rename" />
      </Inspector>,
    );
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Segmented', () => {
  it('seçili değeri işaretler ve değişikliği bildirir', async () => {
    const onChange = vi.fn();
    render(
      <Segmented
        label="File sections"
        value="details"
        onChange={onChange}
        options={[
          { value: 'details', label: 'Details' },
          { value: 'versions', label: 'Versions' },
        ]}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Details' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Versions' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Versions' }));
    expect(onChange).toHaveBeenCalledWith('versions');
    screen.getByRole('radio', { name: 'Details' }).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('versions');
  });
});

describe('BulkBar', () => {
  it('seçim sayısını tekil/çoğul yazar', () => {
    const { rerender } = render(
      <BulkBar count={1} noun="item">
        <button type="button">Clear</button>
      </BulkBar>,
    );
    expect(screen.getByTestId('bulk-bar')).toHaveTextContent('1 item selected');
    rerender(
      <BulkBar count={3} noun="item">
        <button type="button">Clear</button>
      </BulkBar>,
    );
    expect(screen.getByTestId('bulk-bar')).toHaveTextContent('3 items selected');
    rerender(
      <BulkBar count={0} noun="item">
        <button type="button">Clear</button>
      </BulkBar>,
    );
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
  });
});

describe('ViewerDock', () => {
  it('etkin araç basılı, sayı erişilebilir adda; tıklama bildirilir', async () => {
    const onClick = vi.fn();
    render(
      <ViewerDock
        label="Viewer tools"
        groups={[
          [{ id: 'fit', icon: 'fit', label: 'Fit to view', onClick }],
          [
            { id: 'issues', icon: 'issue', label: 'Issues', count: 3, active: true, onClick },
            { id: 'place', icon: 'pin', label: 'Add issue', disabled: true, onClick },
          ],
          [],
        ]}
      />,
    );
    const toolbar = screen.getByRole('toolbar', { name: 'Viewer tools' });
    expect(toolbar.querySelectorAll('.apc-dock-group')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Issues (3)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Fit to view' })).not.toHaveAttribute('aria-pressed');
    expect(screen.getByRole('button', { name: 'Add issue' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Fit to view' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
