// Regras puras da edição de meta (formulário Editar meta).

/* ---------- EDI-M3: desmarcar "Esta meta é uma devolutiva" ---------- */
// Campos de controle acrescentados ao guardar; não fazem parte da devolutiva.
const CONTROLE_GUARDADA = ['guardadaEm', 'guardadaPor', 'guardadaPorId'];

const temConteudo = devolutiva => !!devolutiva && typeof devolutiva === 'object' && Object.keys(devolutiva).length > 0;

// Pergunta (formato do ModalConfirmar) antes de desmarcar a devolutiva de uma
// meta já gravada. Meta nova ou sem dados de devolutiva: nada a perguntar.
export function confirmacaoDesmarcarDevolutiva(meta) {
  if (!temConteudo(meta?.devolutiva)) return null;
  const analise = meta.devolutiva.analiseIA ? 'a análise da IA, os itens apontados' : 'os dados';
  return {
    titulo: 'Desmarcar a devolutiva?',
    texto: `Ao salvar, ${analise} e as datas da devolutiva deixam de aparecer nesta meta. Nada é apagado: os dados ficam guardados e voltam se a opção for marcada de novo. Os arquivos anexados continuam na meta.`,
    rotuloBotao: 'Desmarcar devolutiva',
  };
}

// Devolutiva que volta ao marcar de novo a opção: a atual ou a guardada, sem os campos de controle.
export function devolutivaRestaurada(meta) {
  if (temConteudo(meta?.devolutiva)) return meta.devolutiva;
  const guardada = meta?.devolutivaGuardada;
  if (!temConteudo(guardada)) return null;
  const copia = { ...guardada };
  for (const k of CONTROLE_GUARDADA) delete copia[k];
  return copia;
}

// Aplica na meta (dentro da mutação) a devolutiva do formulário. Ao desmarcar,
// a devolutiva gravada vai para devolutivaGuardada em vez de ser descartada; ao
// marcar de novo, a guarda é limpa porque os dados voltaram para devolutiva.
// Devolve 'guardada', 'restaurada' ou '' para o histórico.
export function aplicarDevolutivaEditada(meta, devolutiva, usuario, agora) {
  const anterior = meta.devolutiva;
  meta.devolutiva = devolutiva;
  if (!devolutiva && temConteudo(anterior)) {
    meta.devolutivaGuardada = { ...anterior, guardadaEm: agora, guardadaPor: usuario?.nome || '', guardadaPorId: usuario?.id || '' };
    return 'guardada';
  }
  if (devolutiva && meta.devolutivaGuardada) {
    meta.devolutivaGuardada = null;
    return 'restaurada';
  }
  return '';
}
