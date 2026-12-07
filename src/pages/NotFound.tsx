import { Link } from 'react-router';

export default function NotFound() {
  return (
    <div className="page container">
      <header className="page-head">
        <span className="kicker">404</span>
        <h1 className="h1">This page does not exist.</h1>
        <p className="lede">The link may be old. Everything IléPot does starts from a bill.</p>
        <div className="row">
          <Link to="/" className="btn">
            Home
          </Link>
          <Link to="/bill" className="btn btn-primary">
            Plan a bill
          </Link>
        </div>
      </header>
    </div>
  );
}
