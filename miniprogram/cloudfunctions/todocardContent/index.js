const cloud = require('wx-server-sdk');
const { createHandler } = require('./content');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = createHandler({
  getCaller: () => cloud.getWXContext().OPENID,
  upload: options => cloud.uploadFile(options),
});
