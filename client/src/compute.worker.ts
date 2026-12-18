import { simulate } from "./learn";
self.onmessage = ({ data }) =>
  self.postMessage(simulate(data.bars, data.params));
