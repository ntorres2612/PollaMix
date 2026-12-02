import { inscriptionCopForJornada, pesosFromStoredUsd, pesoPrizeTotals, pesoShareFor, stakePesos, storedUsdForDisplayDollars } from './prize-pesos';

describe('Premio siempre en pesos', () => {
  const previous = process.env.INSCRIPTION_COP;

  afterEach(() => {
    if (previous === undefined) delete process.env.INSCRIPTION_COP;
    else process.env.INSCRIPTION_COP = previous;
  });

  it('calcula 10 inscritos como 200.000 pesos aunque el pago sea en dólares', () => {
    process.env.INSCRIPTION_COP = '20000';
    const totals = pesoPrizeTotals(10);

    expect(totals.revenue).toBe(200000);
    expect(totals.pool).toBe(135620);
    expect(totals.profit).toBe(64380);
    expect(totals.first).toBe(94934);
    expect(totals.second).toBe(27124);
    expect(totals.third).toBe(13562);
  });

  it('las tres primeras jornadas usan 16.000 y la cuarta 20.000', () => {
    process.env.INSCRIPTION_COP = '20000';
    expect(inscriptionCopForJornada(1)).toBe(16000);
    expect(inscriptionCopForJornada(3)).toBe(16000);
    expect(inscriptionCopForJornada(4)).toBe(20000);

    const firstJornadas = pesoPrizeTotals(10, 3, inscriptionCopForJornada(2));
    expect(firstJornadas.revenue).toBe(160000);
    expect(firstJornadas.pool).toBe(108496);
    expect(firstJornadas.first).toBe(75947);
    expect(firstJornadas.second).toBe(21699);
    expect(firstJornadas.third).toBe(10850);

    const fourth = pesoPrizeTotals(10, 2, inscriptionCopForJornada(4));
    expect(fourth.revenue).toBe(200000);
    expect(fourth.third).toBe(0);
    expect(fourth.second).toBe(fourth.pool - fourth.first);
  });

  it('un descuento de la polla de 20.000 se ve en 20.000 aunque el dólar sea otro', () => {
    process.env.INSCRIPTION_COP = '20000';
    expect(stakePesos(7, 7, 20000)).toBe(20000);
    expect(stakePesos(3.5, 7, 20000)).toBe(10000);
    expect(stakePesos(6, 6, null)).toBe(20000);
  });

  it('convierte el saldo guardado en dólares a 16.000, no a 20.000', () => {
    delete process.env.INSCRIPTION_USD;
    delete process.env.PAYMENT_TEST_AMOUNT;
    expect(pesosFromStoredUsd(6, 16000)).toBe(16000);
    expect(pesosFromStoredUsd(4, 16000)).toBe(10667);
    expect(pesosFromStoredUsd(4, 20000)).toBe(13333);
  });

  it('6 dólares de pantalla suman 6 dólares al saldo, no centavos', () => {
    const inscriptionUsd = process.env.INSCRIPTION_USD;
    const testAmount = process.env.PAYMENT_TEST_AMOUNT;
    process.env.INSCRIPTION_COP = '100';
    process.env.INSCRIPTION_USD = '0.5';
    delete process.env.PAYMENT_TEST_AMOUNT;
    const stored = storedUsdForDisplayDollars(6, 3326.96);
    expect(pesosFromStoredUsd(stored, 100)).toBe(Math.round(6 * 3326.96));
    if (inscriptionUsd === undefined) delete process.env.INSCRIPTION_USD;
    else process.env.INSCRIPTION_USD = inscriptionUsd;
    if (testAmount === undefined) delete process.env.PAYMENT_TEST_AMOUNT;
    else process.env.PAYMENT_TEST_AMOUNT = testAmount;
  });

  it('QA conserva el mismo valor en todas las jornadas', () => {
    process.env.INSCRIPTION_COP = '100';
    expect(inscriptionCopForJornada(1)).toBe(100);
    expect(inscriptionCopForJornada(4)).toBe(100);
  });

  it('la cuarta jornada deja el tercer puesto en cero', () => {
    process.env.INSCRIPTION_COP = '20000';
    const totals = pesoPrizeTotals(10, 2);
    expect(totals.third).toBe(0);
    expect(totals.second).toBe(totals.pool - totals.first);
    expect(pesoShareFor({ userId: 3, entryId: 30, position: 3 }, [
      { userId: 1, entryId: 10, position: 1 },
      { userId: 3, entryId: 30, position: 3 },
    ], 10, 2)).toBeNull();
  });
});