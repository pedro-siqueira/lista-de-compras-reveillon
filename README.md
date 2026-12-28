# Lista de Compras · Réveillon (12 pessoas)

🌐 **Site publicado:** <https://pedro-siqueira.github.io/lista-de-compras-reveillon/>  
📦 **Repositório:** <https://github.com/pedro-siqueira/lista-de-compras-reveillon>

Lista de compras interativa feita a partir da planilha **Lista de compras Réveillon (12 pessoas)**, aba **Compras**. É um site estático (HTML, CSS e JavaScript puros, sem backend e sem dependências), pensado para ser publicado gratuitamente em qualquer hospedagem de arquivos estáticos.

> **Em resumo:** marque itens como comprados ou parciais, registre quantidades e observações, exporte tudo como uma mensagem legível no WhatsApp e importe essa mesma mensagem depois — em qualquer aparelho.

---

## O que já está pronto

- **80 itens** da planilha, organizados nas **10 seções** originais (Açougue, Frios e laticínios, Padaria e mercearia, Congelados, Hortifruti, Churrasco, Bebidas, Bebidas alcoólicas, Doces, Descartáveis e higiene).
- Cada item mantém a quantidade planejada, a unidade e o texto **“Para quê / cálculo”** da planilha, exibido como dica de planejamento.
- **Três situações por item:** pendente, parcial e comprado.
  - O círculo à esquerda marca/desmarca como comprado com um toque.
  - Ao abrir o item, dá para escolher **Pendente / Parcial / Comprado**, ajustar a quantidade comprada com `−`/`+` ou digitando, e escrever uma **observação** (até 500 caracteres).
  - Em itens de quantidade única (ex.: `1 un`), a opção “Parcial” fica desabilitada.
  - A situação é derivada da quantidade: `0` → pendente; entre `0` e o planejado → parcial; igual ao planejado → comprado.
- **Progresso ponderado:** itens comprados contam 100%; parciais contam proporcionalmente à quantidade comprada. O percentual nunca mostra 100% enquanto faltar algo.
- **Busca e filtros:** busca por nome, seção, unidade, dica de planejamento ou observação (ignora acentos e maiúsculas); filtros por situação e por seção; seções recolhíveis; estado vazio com “Limpar filtros”.
- **Salvamento automático no navegador** (`localStorage`), com indicador de “Salvo às HH:mm”. Nada é enviado a servidor nenhum.
- **Exportar para WhatsApp:** gera a mensagem com o estado completo, permite **copiar**, **abrir no WhatsApp** (`wa.me`) ou **baixar um `.txt`**.
- **Importar lista:** aceita a mesma mensagem (com ou sem a formatação do WhatsApp), mostra uma **pré-visualização** com contagem de comprados/parciais/pendentes, data de exportação, quantidade de observações e avisos, e só substitui o estado atual depois de **“Aplicar importação”**.
- **Zerar lista** com confirmação (não apaga antes de confirmar).
- **Celular e desktop:** layout responsivo, com barra fixa de ações no celular.
- **Offline / instalável:** service worker com cache dos arquivos (funciona offline depois da primeira visita) e `manifest.webmanifest` com ícones.
- **Acessibilidade:** navegação por teclado, foco visível, rótulos ARIA, diálogos nativos com armadilha de foco, contraste AA e auditoria axe sem violações.

---

## Como usar

1. Abra o site publicado (ou rode localmente — veja abaixo).
2. Toque no **círculo** de um item para marcar como comprado; toque novamente para desmarcar.
3. Toque no **nome do item** para abrir os detalhes:
   - escolha **Parcial** para registrar uma compra incompleta (a quantidade sugerida é a metade; ajuste como quiser);
   - use `−`/`+` ou digite a quantidade e pressione **Enter**;
   - escreva a **observação** — ela é salva enquanto você digita.
4. Acompanhe o andamento no cartão do topo e use a busca, os filtros de situação e as seções para navegar.
5. Para levar a lista a outro aparelho ou compartilhar com alguém:
   1. toque em **Exportar p/ WhatsApp**;
   2. copie a mensagem, abra no WhatsApp ou baixe o `.txt`;
   3. no outro aparelho, abra o site, toque em **Importar**, cole a mensagem, toque em **Analisar mensagem** e depois em **Aplicar importação**.
6. Para recomeçar do zero, use **Zerar lista** no rodapé (pede confirmação).

> **Atenção:** importar **substitui** o estado atual da lista naquele navegador. Se tiver alterações recentes que ainda não foram exportadas, exporte antes de importar.

---

## Exportar e importar pelo WhatsApp

A mensagem exportada é texto comum, sem código escondido, com formatação simples do WhatsApp (`*negrito*`, `_itálico_`). Exemplo com dois comprados, um parcial e uma observação:

```text
🛒 *LISTA DE COMPRAS — RÉVEILLON*
_12 pessoas · 80 itens_
_Atualizada em 28/12/2026 às 14:35_

*RESUMO*
✅ Comprados: 2 de 80
🟡 Parciais: 1
⬜ Pendentes: 77

*✅ COMPRADOS (2)*
▫️ _Açougue_
• Picanha — 4 kg
▫️ _Churrasco_
• Pão de alho — 6 pacotes

*🟡 PARCIAIS (1)*
▫️ _Churrasco_
• Carvão — 4 de 6 sacos 5 kg (faltam 2)
  Obs.: 4 sacos na promoção • Levar sacola
  ↳ Segunda linha da observação

*⬜ PENDENTES (77)*
▫️ _Açougue_
• Fraldinha — 3 kg
...
```

### Regras do formato

- Seções: **✅ COMPRADOS**, **🟡 PARCIAIS** e **⬜ PENDENTES**, nessa ordem; seções vazias são omitidas.
- Itens pendentes e comprados mostram a quantidade planejada; parciais mostram `comprado de planejado (faltam X)`.
- Observações ficam nas linhas seguintes: `Obs.: primeira linha` e `↳ linhas seguintes`. Observações só com espaços não são exportadas.
- **A mensagem contém o estado completo:** ao importar, itens que não aparecem voltam para “pendente”. Exportar sempre pelo próprio app antes de importar.
- Na importação:
  - funciona com **CRLF**, BOM, blocos de código e com ou sem `*`/`_`/emojis estruturais;
  - aceita cabeçalhos alternativos como `COMPRADOS (2)`, `PARCIALMENTE COMPRADOS`, `FALTAM` e `AINDA FALTAM`;
  - quantidades podem ser editadas na mensagem (`0` → pendente; igual/acima do planejado → comprado; ponto ou vírgula decimal são aceitos);
  - itens desconhecidos são ignorados com aviso; itens repetidos usam a última ocorrência (com aviso);
  - quantidade parcial ausente ou inválida usa a sugestão padrão e gera aviso;
  - observações podem conter quebras de linha, marcadores, emojis, `*`, `_` e até linhas que parecem cabeçalhos — tudo é preservado.

Os testes automatizados em `tests/whatsapp.test.mjs` cobrem ida e volta exata, notas com caracteres especiais, mensagens sem formatação, seções ausentes, quantidades editadas, itens desconhecidos/duplicados, erros e 80 estados aleatórios (fuzz determinístico).

---

## Rodar localmente

Requisitos: **Node.js 20 ou superior** (nenhuma dependência para instalar).

```bash
node tools/serve.mjs
# abra http://127.0.0.1:4173
```

Também é possível usar `npm start` ou qualquer servidor estático (por exemplo, `npx serve .`). Use um servidor HTTP; abrir `index.html` direto como `file://` não carrega os módulos ES em todos os navegadores.

### Testes

```bash
node --test tests/*.test.mjs
# ou: npm test
```

São 26 testes (regras de estado/quantidade, dados da planilha, formato e parser do WhatsApp, fuzz). Durante o desenvolvimento, o fluxo completo também foi validado em Chrome real com Playwright (desktop e celular, teclado, toque, offline, falha de armazenamento e auditoria axe).

---

## Hospedagem gratuita: qual escolher?

O site é **100% estático**: basta publicar os arquivos da raiz (`index.html`, `assets/`, `manifest.webmanifest`, `sw.js`). Não há build, variáveis de ambiente, banco de dados nem funções de servidor. Todos os serviços abaixo servem esse tipo de site e oferecem HTTPS gratuito.

| Opção | Limites do plano grátis (conferidos em dez/2026) | Por que escolher | Pontos de atenção |
|---|---|---|---|
| **Cloudflare Pages** ⭐ | **Banda e requisições estáticas ilimitadas**; 500 builds/mês; 20.000 arquivos; 25 MiB por arquivo | Melhor custo-benefício técnico; aguenta qualquer acesso sem se preocupar com cota; upload direto ou Git; domínio próprio grátis | Interface um pouco mais “técnica” que a do Netlify |
| **Netlify** | Plano Free atual baseado em créditos: 300 créditos/mês (aprox. **15 GB de banda** ou ~20 deploys de produção); contas antigas têm 100 GB/mês | **Publicação mais fácil:** arrastar e soltar a pasta (Netlify Drop) ou conectar o Git | Cota de créditos pode apertar se o site for muito acessado; confira as regras atuais |
| **GitHub Pages** | **100 GB/mês** de banda (limite flexível); 1 GB de site; 10 builds/hora; repositório público no plano gratuito | Ótimo se você já usa GitHub; gratuito e estável; funciona em subpasta (`usuario.github.io/repo`) | Exige repositório público e fluxo com Git; sem deploy por arrastar-e-soltar |
| **Vercel** | Plano Hobby: **100 GB/mês** de transferência, 1 milhão de requisições de edge; uso **pessoal e não comercial** | Experiência de deploy excelente com Git; previews por branch | Termos do Hobby restringem uso comercial; para uma lista pessoal de família não há problema |

Outras opções que também funcionam sem mudar nada: **Firebase Hosting** (plano Spark, cota diária de transferência menor), **Render** (site estático) e **Surge.sh** (publicação por linha de comando). Para este projeto, não é necessário backend.

### Recomendação

- **Para ficar tranquilo quanto a acessos e custo:** **Cloudflare Pages**.
- **Para publicar em menos de dois minutos, sem Git:** **Netlify Drop** (arraste a pasta do projeto). Para uma lista de família com pouco tráfego, os créditos do plano Free são mais que suficientes.
- **Se você já versiona no GitHub:** **GitHub Pages**.
- **Se já usa Vercel:** **Vercel** (uso pessoal).

### Passo a passo

#### Cloudflare Pages (recomendado)

1. Crie uma conta gratuita em <https://dash.cloudflare.com/>.
2. Vá em **Workers & Pages → Create → Pages → Upload assets** (ou **Connect to Git**).
3. Dê um nome ao projeto e envie a pasta do projeto (ou conecte o repositório; nesse caso deixe o comando de build vazio e o diretório de saída como a raiz).
4. Publique. O site fica em `https://seu-projeto.pages.dev` (e você pode anexar um domínio próprio depois).

#### Netlify (mais simples)

1. Acesse <https://app.netlify.com/drop> e faça login/crie uma conta gratuita.
2. Arraste a pasta do projeto para a área indicada (ou conecte o repositório nas configurações do site; não há comando de build).
3. O site fica em `https://seu-site.netlify.app`.

#### GitHub Pages

1. Crie um repositório público e envie os arquivos do projeto para a branch `main`.
2. Em **Settings → Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/(root)`.
3. O site fica em `https://seu-usuario.github.io/nome-do-repo/`. O arquivo `.nojekyll` já está incluído para publicar todos os arquivos.

#### Vercel

1. Em <https://vercel.com/>, importe o repositório ou rode `npx vercel` na pasta do projeto.
2. Framework preset: **Other**; sem comando de build; diretório de saída: a raiz.
3. O site fica em `https://seu-projeto.vercel.app`.

> Limites de planos gratuitos mudam com frequência. Os números acima foram conferidos em dezembro de 2026; confirme nas páginas oficiais antes de decidir.

---

## Estrutura do projeto

```text
.
├── index.html                  # página única (hero, filtros, modais, ícones SVG)
├── manifest.webmanifest        # metadados PWA
├── sw.js                       # cache offline (network-first com fallback em cache)
├── assets/
│   ├── styles.css              # identidade visual e responsividade
│   ├── app.js                  # interface, filtros, teclado, diálogos, persistência
│   ├── list-data.js            # 80 itens e 10 seções extraídos da planilha
│   ├── list-state.js           # regras de estado, quantidades e estatísticas
│   ├── whatsapp.js             # geração e leitura da mensagem do WhatsApp
│   ├── favicon.svg
│   ├── fonts/                  # Fraunces + DM Sans (locais, licença OFL)
│   └── icons/                  # ícones do PWA
├── tests/
│   ├── list-state.test.mjs
│   └── whatsapp.test.mjs
├── tools/
│   └── serve.mjs               # servidor local sem dependências
├── package.json                # apenas scripts de start/test; sem dependências
├── .nojekyll                   # GitHub Pages
└── README.md
```

---

## Privacidade e limitações

- **Os dados ficam somente no navegador usado** (`localStorage`, chave `lista-compras-reveillon:v1`). O site não tem analytics, login, banco de dados nem servidor.
- Limpar os dados do navegador, usar outra pessoa/computador ou o modo privado implica começar do zero — por isso exporte a mensagem como backup.
- A sincronização entre aparelhos é **manual**, via exportar/importar pelo WhatsApp. Duas pessoas editando ao mesmo tempo não veem as mudanças uma da outra até reimportarem a mensagem mais recente.
- Se um dia quiser edição colaborativa em tempo real, será necessário um backend (por exemplo, Firebase ou Supabase) com autenticação e regras de acesso; o front-end atual pode continuar sendo usado como base.
- Ao importar, o estado anterior é substituído. A pré-visualização e os avisos existem justamente para você conferir antes de aplicar.

---

## Personalizar e atualizar

- **Itens:** edite `assets/list-data.js` (cada item tem `id`, `name`, `qty`, `unit`, `sectionId` e `planning`) ou gere novamente a partir da planilha.
- **Cores, fontes e espaçamentos:** variáveis CSS no início de `assets/styles.css`.
- **Mensagem do WhatsApp:** `assets/whatsapp.js` (`buildWhatsAppMessage` e `parseWhatsAppMessage`).
- **Após alterar arquivos estáticos:** troque `CACHE_VERSION` em `sw.js` para que instalações antigas do PWA descartem o cache velho.
- **Fontes:** Fraunces e DM Sans são distribuídas sob SIL Open Font License; os textos das licenças estão em `assets/fonts/`.

---

Feito para a ceia de Réveillon de 12 pessoas. Bom apetite e boa festa! 🎉
