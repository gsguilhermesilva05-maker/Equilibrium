# Recomendações de cabeçalhos para publicação

O backend Express aplica CSP, `X-Content-Type-Options`, `Referrer-Policy` e
`Permissions-Policy` aos endpoints e arquivos estáticos em produção. O Vite em
desenvolvimento não aplica esses cabeçalhos à página pública; as respostas do
proxy `/api` recebem os cabeçalhos do backend. Confirme os cabeçalhos no origin
publicado e configure os equivalentes no proxy de borda quando ele servir ou
substituir respostas.

## Cabeçalhos recomendados

O backend envia estes cabeçalhos:

```http
Content-Security-Policy: default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
```

A política CSP acima corresponde aos recursos locais usados pelo build atual.
Revise-a se recursos externos ou estilos/scripts inline forem adicionados.
`frame-ancestors` precisa ser enviado como cabeçalho HTTP; uma meta tag não o
substitui.

## HTTPS e HSTS

Publique o site apenas por HTTPS. O backend envia HSTS somente em produção
quando a conexão é reconhecida como HTTPS. Atrás de um proxy TLS, configure
`TRUST_PROXY=1` apenas se esse proxy for confiável e remover cabeçalhos
encaminhados por clientes externos. HSTS também pode ser configurado no proxy
depois de confirmar HTTPS no domínio:

```http
Strict-Transport-Security: max-age=31536000
```

Adicione `includeSubDomains` somente se todos os subdomínios suportarem HTTPS.
Não use `preload` sem uma decisão explícita e verificação dos requisitos de
preload do domínio.

## Ambientes

- **Local:** estas recomendações não ativam proteção HTTP; `localhost` usa a
  configuração padrão do Vite.
- **Desenvolvimento:** não aplique a CSP de produção ao servidor Vite sem
  validar o HMR e o WebSocket de desenvolvimento.
- **Hospedagem:** configure os cabeçalhos no provedor ou servidor web, e
  verifique as respostas reais com as ferramentas do navegador ou `curl`.
  HSTS só se aplica após a publicação HTTPS estar funcionando.
