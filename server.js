const express = require('express');
const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(__dirname));

let WX_ARTICLES=[];
try{WX_ARTICLES=JSON.parse(require('fs').readFileSync(__dirname+'/wx_articles.json','utf8'));}catch(e){console.error('wx load fail:',e.message);}


app.get('/api/wx-articles', (req, res) => {
  res.json({ok: true, items: WX_ARTICLES});
});

require('./bre_scan')(app);
require('./coze_service')(app);

app.listen(PORT, () => console.log('Server on :' + PORT));
