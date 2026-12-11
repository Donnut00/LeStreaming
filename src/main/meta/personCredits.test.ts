import { describe, expect, it } from 'vitest'
import { filterAndSortPersonCredits } from './personCredits'

describe('filterAndSortPersonCredits', () => {
  it('splits cast into deduped movies and series, excludes self/talk/news/reality/doc-self/awards, keeps real voice acting, and sorts by vote_count then year desc', () => {
    const cast = [
      // 1. Self talk-show credit (TV + Talk genre 10767 + Self)
      {
        id: 1001,
        media_type: 'tv',
        name: 'The Tonight Show Starring Jimmy Fallon',
        character: 'Self - Guest',
        genre_ids: [10767, 35],
        poster_path: '/tonight.jpg',
        first_air_date: '2014-02-17',
        vote_count: 350
      },
      // 2. Talk/News/Reality without Self character
      {
        id: 1002,
        media_type: 'tv',
        name: 'Good Morning America',
        character: 'Guest',
        genre_ids: [10763],
        poster_path: '/gma.jpg',
        first_air_date: '1975-11-03',
        vote_count: 100
      },
      {
        id: 1003,
        media_type: 'tv',
        name: 'Some Reality Show',
        character: '',
        genre_ids: [10764],
        poster_path: '/reality.jpg',
        first_air_date: '2020-01-01',
        vote_count: 50
      },
      // 3. Documentary self credit (movie + genre 99 + Self)
      {
        id: 2001,
        media_type: 'movie',
        title: 'Making of Taxi Driver',
        character: 'Himself',
        genre_ids: [99],
        poster_path: '/doc.jpg',
        release_date: '1999-05-01',
        vote_count: 120
      },
      // 4. Awards / ceremony credit
      {
        id: 2002,
        media_type: 'tv',
        name: 'The 92nd Academy Awards',
        character: 'Presenter',
        genre_ids: [18],
        poster_path: '/oscars.jpg',
        first_air_date: '2020-02-09',
        vote_count: 90
      },
      // 5. Self (voice) should be excluded
      {
        id: 2003,
        media_type: 'movie',
        title: 'Narrated Special',
        character: 'Self (voice)',
        genre_ids: [18],
        poster_path: '/selfvoice.jpg',
        release_date: '2018-01-01',
        vote_count: 200
      },
      // 6. Real voice acting role MUST be kept
      {
        id: 3001,
        media_type: 'movie',
        title: 'Shark Tale',
        character: 'Don Lino (voice)',
        genre_ids: [16, 35, 10751],
        poster_path: '/shark.jpg',
        release_date: '2004-10-01',
        vote_count: 6200
      },
      // 7. Real movie (higher vote_count) + duplicate entry
      {
        id: 3002,
        media_type: 'movie',
        title: 'Taxi Driver',
        character: 'Travis Bickle',
        genre_ids: [80, 18],
        poster_path: '/taxi.jpg',
        release_date: '1976-02-08',
        vote_count: 12000
      },
      {
        id: 3002,
        media_type: 'movie',
        title: 'Taxi Driver',
        character: 'Travis Bickle',
        genre_ids: [80, 18],
        poster_path: '/taxi.jpg',
        release_date: '1976-02-08',
        vote_count: 12000
      },
      // 8. Real movie (same vote_count as another, newer year comes first)
      {
        id: 3003,
        media_type: 'movie',
        title: 'The Irishman',
        character: 'Frank Sheeran',
        genre_ids: [80, 18],
        poster_path: '/irishman.jpg',
        release_date: '2019-11-01',
        vote_count: 6200
      },
      // 9. Real series
      {
        id: 4001,
        media_type: 'tv',
        name: 'Zero Day',
        character: 'George Mullen',
        genre_ids: [18, 9648],
        poster_path: '/zeroday.jpg',
        first_air_date: '2025-02-20',
        vote_count: 450
      },
      // 10. Item with no title/name
      {
        id: 5001,
        media_type: 'movie',
        character: 'Unknown',
        vote_count: 10
      }
    ]

    const result = filterAndSortPersonCredits(cast)

    expect(result.movies.map((m) => m.name)).toEqual([
      'Taxi Driver',
      'The Irishman',
      'Shark Tale'
    ])
    expect(result.movies[0]).toMatchObject({
      id: 'tmdb:movie:3002',
      type: 'movie',
      poster: 'https://image.tmdb.org/t/p/w342/taxi.jpg',
      year: 1976
    })
    expect(result.series.map((s) => s.name)).toEqual(['Zero Day'])
    expect(result.series[0]).toMatchObject({
      id: 'tmdb:series:4001',
      type: 'series',
      poster: 'https://image.tmdb.org/t/p/w342/zeroday.jpg',
      year: 2025
    })
  })

  it('caps movies and series independently at 300 items (no 40 cap)', () => {
    const cast = Array.from({ length: 350 }, (_, i) => ({
      id: i + 1,
      media_type: 'movie',
      title: `Film ${i + 1}`,
      character: `Role ${i + 1}`,
      vote_count: 400 - i
    }))
    const result = filterAndSortPersonCredits(cast)
    expect(result.movies).toHaveLength(300)
    expect(result.movies[0].name).toBe('Film 1')
    expect(result.movies[299].name).toBe('Film 300')
  })
})
