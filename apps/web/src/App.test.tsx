import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App.js';

describe('App', () => {
  it('boş proje listesini gösterir', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Projeler' })).toBeInTheDocument();
    expect(screen.getByText('Henüz bir projeye üye değilsiniz.')).toBeInTheDocument();
  });
});
