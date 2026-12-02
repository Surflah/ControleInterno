/**
 * Utilitários puros de texto, CPF, datas por extenso e IDs do Google Drive.
 */

export function removerAcentos(texto: string): string {
  return (texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'C');
}

export function normalizarNomeChave(nome: string): string {
  return removerAcentos(nome)
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizarNomeArquivoDrive(nome: string): string {
  return removerAcentos(nome)
    .toUpperCase()
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/[^A-Z0-9\s\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatarCPF(valor: string): string {
  const digitos = (valor || '').replace(/\D/g, '').slice(0, 11);
  if (digitos.length <= 3) return digitos;
  if (digitos.length <= 6) return `${digitos.slice(0, 3)}.${digitos.slice(3)}`;
  if (digitos.length <= 9) {
    return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6)}`;
  }
  return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9, 11)}`;
}

export function validarCPF(valor: string): boolean {
  const cpf = (valor || '').replace(/\D/g, '');
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  let soma = 0;
  for (let i = 0; i < 9; i++) {
    soma += Number(cpf[i]) * (10 - i);
  }
  let resto = (soma * 10) % 11;
  if (resto === 10) resto = 0;
  if (resto !== Number(cpf[9])) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) {
    soma += Number(cpf[i]) * (11 - i);
  }
  resto = (soma * 10) % 11;
  if (resto === 10) resto = 0;
  return resto === Number(cpf[10]);
}

const MESES_PT = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

export function obterDataAtualPartesSP(date: Date = new Date()): {
  dia: number;
  mes: number;
  ano: number;
  extenso: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const iso = formatter.format(date); // YYYY-MM-DD
  const [anoStr, mesStr, diaStr] = iso.split('-');
  const ano = Number(anoStr);
  const mes = Number(mesStr);
  const dia = Number(diaStr);
  const nomeMes = MESES_PT[mes - 1] || 'janeiro';
  return {
    dia,
    mes,
    ano,
    extenso: `${dia} de ${nomeMes} de ${ano}`,
  };
}

export function formatarNumeroParecer(sequencial: number, ano: number): string {
  const numStr = String(sequencial).padStart(2, '0');
  return `${numStr}-${ano}`;
}

export function extrairIdPastaDrive(urlOuId: string): string | null {
  if (!urlOuId) return null;
  const limpo = urlOuId.trim();
  const matchFolder = limpo.match(/folders\/([a-zA-Z0-9_-]{10,})/);
  if (matchFolder) return matchFolder[1];
  const matchIdParam = limpo.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (matchIdParam) return matchIdParam[1];
  if (/^[a-zA-Z0-9_-]{12,}$/.test(limpo)) return limpo;
  return null;
}

export function extrairCompetenciaDeTextoOuNome(
  nomeArquivo: string,
  textoPrimeirasPaginas: string
): string | null {
  // 1) Tenta extrair de "Período Folha: MM/YYYY" ou "Periodo Folha: MM/YYYY" dentro do PDF
  const matchPdf = textoPrimeirasPaginas.match(
    /Per[ií]odo\s+Folha:\s*(?:.*?\s)?(\d{2})\/(\d{4})/i
  );
  if (matchPdf) {
    return `${matchPdf[1]}-${matchPdf[2]}`;
  }
  // 2) Tenta qualquer MM/YYYY próximo ao cabeçalho de funcionário no PDF
  const matchBarra = textoPrimeirasPaginas.match(/\b(0[1-9]|1[0-3])\/(20\d{2})\b/);
  if (matchBarra) {
    return `${matchBarra[1]}-${matchBarra[2]}`;
  }
  // 3) Tenta extrair do nome do arquivo (ex: "Holerites 08 2026.pdf" ou "08-2026.pdf")
  const matchNome = nomeArquivo.match(/\b(0[1-9]|1[0-3])[\s\-_.]+(20\d{2})\b/);
  if (matchNome) {
    return `${matchNome[1]}-${matchNome[2]}`;
  }
  return null;
}
