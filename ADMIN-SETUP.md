# Equilibrium Admin V1

## ConfiguraÃ§Ã£o local

1. Instale as dependÃªncias com `npm.cmd install`.
2. Gere o hash da senha em um terminal interativo: `npm.cmd run admin:hash`. Informe uma senha exclusiva com pelo menos 16 caracteres; a senha nÃ£o aparece no terminal.
3. Copie `.env.example` para `.env` e configure `ADMIN_USERNAME` e `ADMIN_PASSWORD_HASH`. O arquivo `.env` nÃ£o deve ser publicado.
4. Inicie com `npm.cmd run dev`. O comando inicia o backend e o Vite.

O site fica em `http://localhost:5173/` e o painel em `http://localhost:5173/admin`. O primeiro administrador Ã© provisionado quando o banco ainda nÃ£o tem uma conta. NÃ£o hÃ¡ cadastro pÃºblico.

## Controles

O painel oferece VisÃ£o geral, Controle do site, Gerenciar seÃ§Ãµes e Acesso e seguranÃ§a. As opÃ§Ãµes de site sÃ£o Normal, Lockdown e ManutenÃ§Ã£o. Lockdown e manutenÃ§Ã£o respondem com HTTP 503 para todas as pÃ¡ginas e APIs pÃºblicas; `/admin`, seus arquivos e as rotas autenticadas `/api/admin` continuam acessÃ­veis.

As seÃ§Ãµes pÃºblicas controladas sÃ£o InÃ­cio, Despesas, Objetivos, Minha Renda e ConfiguraÃ§Ãµes. O servidor persiste Ativa, Desativada ou Em desenvolvimento. A interface oculta seÃ§Ãµes desativadas e apresenta a mensagem de desenvolvimento solicitada.

Os dados financeiros continuam armazenados no IndexedDB de cada navegador. O backend bloqueia o carregamento do site durante lockdown, mas nÃ£o consegue autorizar operaÃ§Ãµes individuais sobre dados que nunca passam pelo servidor. Uma pessoa que jÃ¡ carregou a aplicaÃ§Ã£o pode manter dados na aba ou alterar o JavaScript local; mover essa autorizaÃ§Ã£o para o backend exigiria migrar os dados financeiros para uma API e armazenamento remoto, fora do escopo de uma correÃ§Ã£o cirÃºrgica.

## Banco de dados

O caminho padrÃ£o permanece `data/senhaforte.sqlite` para preservar as configuraÃ§Ãµes administrativas existentes. Configure `DATABASE_PATH` para um volume persistente e privado se necessÃ¡rio. O banco contÃ©m credenciais com hash, sessÃµes, estados do site e das seÃ§Ãµes, contagens agregadas e histÃ³rico administrativo. NÃ£o apague esse arquivo ao atualizar a aplicaÃ§Ã£o.

## ProduÃ§Ã£o

Execute `npm.cmd run build` e inicie `npm.cmd run start` com `NODE_ENV=production`, `PRODUCTION_ADMIN_USERNAME`, `PRODUCTION_ADMIN_PASSWORD_HASH`, `DATABASE_PATH`, `HOST` e `PORT` definidos. A inicializaÃ§Ã£o de produÃ§Ã£o exige as variÃ¡veis administrativas prÃ³prias do ambiente de hospedagem, rejeita hashes bcrypt com custo fora de 12â€“14 e nÃ£o reutiliza `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH` locais. Gere o hash com `npm.cmd run admin:hash` e senha exclusiva de pelo menos 16 caracteres; configure os segredos no ambiente da hospedagem, nunca em arquivos publicados. AtrÃ¡s de um proxy HTTPS confiÃ¡vel, configure TLS no proxy e `TRUST_PROXY=1` para habilitar cookies Secure e HSTS. NÃ£o exponha `.env` nem o SQLite.

O domÃ­nio pÃºblico precisa encaminhar pÃ¡ginas, arquivos e APIs pelo servidor Express. Hospedagem somente estÃ¡tica ou CDN que ignore esse backend nÃ£o consegue aplicar o lockdown e os estados administrativos.
