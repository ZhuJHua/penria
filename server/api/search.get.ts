import { endpoint } from "../http/endpoint";
import { handleSearchRequest } from "../http/search";

export default endpoint(handleSearchRequest);
