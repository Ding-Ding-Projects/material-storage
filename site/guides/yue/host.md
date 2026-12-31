# 你自己嘅主機

網頁版係成個程式喺瀏覽器入面行，加埋一部主機，幫你喺自己部機保管帳戶同鎖住嘅檔案。部主機開唔到啲檔案。

```
docker run -d --name material-storage --restart unless-stopped -p 8787:8787 -v material-storage:/data ghcr.io/ding-ding-projects/material-storage
```

之後開 `http://localhost:8787`，或者喺第二部機開嗰部機嘅地址。喺嗰度開嘅第一個帳戶就係部主機嘅主人。其他人要有邀請先開到，除非你設定咗 `OPEN_ACCOUNTS=1`。

其他設定同唔用 Docker 嘅做法，喺[英文版](docs/OWN-HOST.md)。

## 喺屋企用普通 http

喺屋企用普通 `http` 都行到。不過瀏覽器記唔住登入，所以每次重新載入都會問密碼。

**如果其他人經互聯網連入嚟，就要用 https。** 將佢放喺一個加 https 嘅程式後面，例如 Caddy，再設定 `PROXIES=1`。冇 https，中途嘅人可以改瀏覽器攞到嘅程式。無論點，檔案都係鎖住嘅。
