import { getMediaUrl } from '../../apiUrl'
export function websiteImageUrl(value:string) {
  if(value.startsWith('/images/'))return '/site-preview'+value
  if(/^https:\/\//i.test(value))return value
  return getMediaUrl(value)||''
}
