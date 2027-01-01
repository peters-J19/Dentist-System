// netlify runs the whole express app as one function
const serverless = require('serverless-http');

exports.handler = serverless(require('../app'));
