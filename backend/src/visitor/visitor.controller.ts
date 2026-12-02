import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';

const CACHE_MS = 6 * 60 * 60 * 1000;

@Controller('visitor')
export class VisitorController {
  private readonly cache = new Map<string, { country: string; at: number }>();

  @Get('country')
  async country(@Req() request: Request) {
    const ip = clientIp(request);
    if (!ip) return currencyOf('US');

    const cached = this.cache.get(ip);
    if (cached && Date.now() - cached.at < CACHE_MS) {
      return currencyOf(cached.country);
    }

    const country = await lookupCountry(ip);
    this.cache.set(ip, { country, at: Date.now() });
    return currencyOf(country);
  }
}

function currencyOf(country: string) {
  const code = country === 'CO' ? 'CO' : country === 'US' ? 'US' : 'OTHER';
  return {
    country: code,
    currency: code === 'CO' ? 'COP' : 'USD',
  };
}

function clientIp(request: Request) {
  const forwarded = request.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded.join(',') : forwarded ?? '';
  const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const ip = normalizeIp(parts[index]);
    if (ip && !isPrivate(ip)) return ip;
  }
  const fallback = normalizeIp(request.socket?.remoteAddress ?? '');
  return fallback && !isPrivate(fallback) ? fallback : '';
}

function normalizeIp(value: string) {
  const ip = value.replace(/^::ffff:/, '').trim();
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || ip.includes(':') ? ip : '';
}

function isPrivate(ip: string) {
  if (ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80')) {
    return true;
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => part > 255)) return ip.includes(':');
  const [a, b] = parts;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

async function lookupCountry(ip: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,countryCode`,
      { signal: controller.signal },
    );
    if (!response.ok) return 'US';
    const body = await response.json() as { status?: string; countryCode?: string };
    if (body.status !== 'success') return 'US';
    return (body.countryCode ?? 'US').toUpperCase();
  } catch {
    return 'US';
  } finally {
    clearTimeout(timer);
  }
}
