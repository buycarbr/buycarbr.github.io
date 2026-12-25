# BUY CAR

Marketplace automotivo inteligente em português brasileiro. Escolha seu orçamento
e descubra carros disponíveis para compra.

**Site:** https://buycarbr.github.io/

## Versão atual

Versão pública de demonstração, instalável como PWA (site instalável) e hospedada
gratuitamente no GitHub Pages:

- Vitrine pública de carros (veículos de demonstração, identificados como tal)
- Simulação de orçamento com seletor arrastável (R$ 10.000 a R$ 500.000) após o login
- Busca com filtros e ordenação, detalhes, favoritos e estimativa de financiamento
- Acesso de demonstração e cadastro local de teste (dados apenas no aparelho)
- Funciona offline depois da primeira visita

## Próximos passos

- Estoque real de veículos e vendedores
- Contas reais com backend (cadastro válido em qualquer aparelho)
- Verificação de e-mail por código e conferência oficial de CPF
- Entrada com Instagram pelo mecanismo oficial da Meta

## Estrutura

Site estático sem dependências: `index.html`, `styles.css`, `app.js`,
`manifest.webmanifest`, `sw.js` (service worker) e `offline.html`.

Fotos dos veículos de demonstração: Wikimedia Commons, com autores e licenças em [CREDITOS.md](CREDITOS.md).
