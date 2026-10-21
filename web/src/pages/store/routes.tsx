import { useParams } from 'react-router-dom';
import StoreLayout from './StoreLayout';

/** /s/:slug/* on Woriki: the store frame, with its pages inside. */
export default function StoreRoute() {
  const { slug = '' } = useParams();
  return <StoreLayout key={slug} slug={slug} base={`/s/${slug}`} />;
}
