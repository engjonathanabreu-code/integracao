import { Component, Suspense, lazy, useState } from "react";

// Telas pesadas fora de Metas e Clientes (CRM, Financeiro, Agentes IA) só são baixadas
// quando alguém abre uma delas. O service worker guarda esses arquivos junto com o
// restante, então depois do primeiro acesso elas também abrem sem internet.

export const MENSAGEM_FALHA_MODULO = "Não foi possível carregar esta tela. Confira a internet e tente de novo.";

// Um único download por arquivo, compartilhado pelas telas que vêm dele
// (ex.: Financeiro e FinanceiroCliente). Se falhar, o próximo pedido baixa de novo.
export function carregadorModulo(importar) {
  let promessa = null;
  return function carregar() {
    if (!promessa) promessa = Promise.resolve().then(importar).catch((erro) => {
      promessa = null;
      const falha = erro instanceof Error ? erro : new Error(String(erro));
      falha.moduloSobDemanda = true;
      throw falha;
    });
    return promessa;
  };
}

export const falhaDeCarregamento = (erro) => !!erro?.moduloSobDemanda;

// Só a falha ao baixar o arquivo fica aqui; erro de dentro da tela segue para a proteção geral.
class FalhaModulo extends Component {
  constructor(props) { super(props); this.state = { erro: null }; }
  static getDerivedStateFromError(erro) { return { erro }; }
  render() {
    const { erro } = this.state;
    if (!erro) return this.props.children;
    if (!falhaDeCarregamento(erro)) throw erro;
    const { tentativas, onTentarDeNovo, pagina } = this.props;
    return (
      <div className={pagina ? "contem" : undefined}>
        <div role="alert" className="crm-erro">
          {MENSAGEM_FALHA_MODULO}
          <button className="btn btn-sm" onClick={onTentarDeNovo}>Tentar de novo</button>
          {tentativas > 0 && <button className="btn btn-sm" onClick={() => window.location.reload()}>Recarregar a página</button>}
        </div>
      </div>
    );
  }
}

export function CarregandoModulo({ rotulo, pagina }) {
  return <div className={pagina ? "contem" : undefined}><p role="status">Carregando {rotulo}…</p></div>;
}

// Componente que baixa a tela na primeira vez que aparece e mostra "Carregando…" enquanto isso.
// pagina: true para telas inteiras (usa a margem padrão); false para partes de outra tela.
export function sobDemanda(carregar, exportacao = "default", { rotulo = "a tela", pagina = true } = {}) {
  const criar = () => lazy(() => carregar().then((modulo) => ({ default: modulo[exportacao] })));
  let Tela = criar();
  function ModuloSobDemanda(props) {
    const [tentativas, setTentativas] = useState(0);
    const tentarDeNovo = () => { Tela = criar(); setTentativas((t) => t + 1); };
    return (
      <FalhaModulo key={tentativas} tentativas={tentativas} pagina={pagina} onTentarDeNovo={tentarDeNovo}>
        <Suspense fallback={<CarregandoModulo rotulo={rotulo} pagina={pagina} />}><Tela {...props} /></Suspense>
      </FalhaModulo>
    );
  }
  ModuloSobDemanda.displayName = `SobDemanda(${exportacao === "default" ? rotulo : exportacao})`;
  return ModuloSobDemanda;
}
