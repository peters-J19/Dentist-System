// local dev server (npm run dev)
require('dotenv').config();

const express = require('express');
const cors = require('cors');

const PORT = process.env.PORT || 5000;

// cors only matters locally, online the site and the api share one address
express()
  .use(cors())
  .use(require('./app'))
  .listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
