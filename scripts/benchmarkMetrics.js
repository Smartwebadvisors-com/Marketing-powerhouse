function countValidAbstentions(results) {
  return (Array.isArray(results) ? results : []).filter((item) => item?.abstention === true && item?.actuallyUsed !== true && item?.validated === true && item?.semanticallyValid === true).length;
}

module.exports = { countValidAbstentions };
