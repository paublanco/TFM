(define (problem max-time-test)
    (:domain student-sprints-discrete)

    (:objects
        a1 a2 a3 - task
        s1 s2 - student
    )

    (:init
        (not-started a1)
        (not-started a2)
        (not-started a3)
        
        ;; A2 i A3 depenen de A1
        (depends-on a2 a1)
        (depends-on a3 a1)

        ;; Cost de les tasques
        (= (task-cost a1) 5.0)
        (= (task-cost a2) 5.0)
        (= (task-cost a3) 3.0)

        ;; Inicialitzem a 0
        (= (task-end-time a1) 0.0)
        (= (task-end-time a2) 0.0)
        (= (task-end-time a3) 0.0)

        ;; Capacitats dels estudiants
        (= (student-capacity s1) 15.0)
        (= (student-capacity s2) 15.0)
        
        (= (student-points-spent s1) 0.0)
        (= (student-points-spent s2) 0.0)
        (= (student-time-spent s1) 0.0)
        (= (student-time-spent s2) 0.0)

        ;; CONFIGURACIÓ DE L'SPRINT
        (= (sprint-max-time) 10.0)    ;; <--- Canvia-ho a 8.0 per veure com salta a 2 sprints!
        (= (sprint-count) 0)
    )

    (:goal
        (and
            (completed a1)
            (completed a2)
            (completed a3)
        )
    )

    (:metric minimize (sprint-count))
)