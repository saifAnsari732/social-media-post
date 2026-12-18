const roots={
  accounts:"https://mybusinessaccountmanagement.googleapis.com/v1",
  info:"https://mybusinessbusinessinformation.googleapis.com/v1",
  business:"https://mybusiness.googleapis.com/v4"
};
export async function businessRequest(root,path,token,{method="GET",body}={},fetcher=fetch) {
  if (!Object.hasOwn(roots,root) || !/^\/[a-zA-Z0-9/_:-]+(?:\?[a-zA-Z0-9_.,%=&-]+)?$/.test(path) || path.includes(".."))
    throw new Error("Invalid Google Business resource.");
  const res=await fetcher(roots[root]+path,{method,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),
    headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await res.json().catch(()=>({}));
  if (!res.ok) {
    const message = res.status === 403
      ? "Google Business API returned HTTP 403. Verify API approval in the OAuth client's Google Cloud project and access to the Business Profile."
      : "Google Business API returned HTTP "+res.status+". Check API access and account permissions.";
    throw Object.assign(new Error(message), { status: res.status });
  }
  return data;
}
export async function businessLocations(token,request=businessRequest) {
  const accounts=[];
  let page;
  do {
    const data=await request("accounts","/accounts"+(page?"?pageToken="+encodeURIComponent(page):""),token);
    accounts.push(...(data.accounts || [])); page=data.nextPageToken;
  } while(page);
  const locations=[];
  for (const account of accounts) {
    if (!/^accounts\/\d+$/.test(account.name || "")) continue;
    page=null;
    do {
      const data=await request("info","/"+account.name+"/locations?readMask=name,title,storeCode,storefrontAddress,categories,websiteUri,phoneNumbers,regularHours,specialHours,metadata,profile"+(page?"&pageToken="+encodeURIComponent(page):""),token);
      for (const location of data.locations || []) if (/^locations\/\d+$/.test(location.name || ""))
        locations.push({locationId:location.name,accountId:account.name,title:location.title,raw:location});
      page=data.nextPageToken;
    } while(page);
  }
  return {accounts,locations};
}

export async function authorizedBusinessLocations(account, refresh, list=businessLocations) {
  let token=account.accessToken;
  const needsRefresh=!token || Date.parse(account.tokenExpiresAt)<=Date.now()+60000;
  if (needsRefresh && account.refreshToken) {
    token=await refresh(account);
    return {token,...await list(token)};
  }
  if (!token) throw new Error("Reconnect Google Business.");
  try {
    return {token,...await list(token)};
  } catch (error) {
    if (error.status!==401 || !account.refreshToken) throw error;
    token=await refresh(account);
    return {token,...await list(token)};
  }
}
