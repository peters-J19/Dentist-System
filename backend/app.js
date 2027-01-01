// the express app itself. server.js runs it locally, functions/api.js on netlify
const express = require('express');

const app = express();
app.use(express.json());

// everything below needs a logged in user
app.use('/api', require('./auth'), require('./routes/dataRoutes'));

module.exports = app;
