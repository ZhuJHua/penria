import { handleAuthForward } from "../../http/auth";
import { endpoint } from "../../http/endpoint";

export default endpoint(handleAuthForward);
